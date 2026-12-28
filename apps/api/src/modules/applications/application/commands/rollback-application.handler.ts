import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate } from "@/shared/domain/project-role";
import { Deployment } from "@/modules/applications/domain/deployment.entity";
import { alreadyDeploying } from "@/modules/applications/application/deployment-launcher";
import { applicationNotFound } from "@/modules/applications/application/find-application";

import type { AuditLog } from "@/shared/application/audit.port";
import type { SecretBox } from "@/shared/domain/secret-box";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { ApplicationRuntime } from "@/modules/applications/domain/application-runtime";
import type { Application } from "@/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { DeploymentQueue } from "@/modules/applications/domain/deployment-queue";
import type { DeploymentState } from "@/modules/applications/domain/deployment.entity";
import type { DeploymentRepository } from "@/modules/applications/domain/deployment.repository";
import type { Domain } from "@/modules/applications/domain/domain";
import type { DomainRepository } from "@/modules/applications/domain/domain.repository";
import type { StatusEvents } from "@/modules/applications/domain/status-events";
import type { RollbackApplicationCommand } from "./rollback-application.command";

export class RollbackApplicationHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly deployments: DeploymentRepository,
    private readonly domains: DomainRepository,
    private readonly secrets: SecretBox,
    private readonly runtime: ApplicationRuntime,
    private readonly queue: DeploymentQueue,
    private readonly events: StatusEvents,
    private readonly audit: AuditLog<"application.deploy", "application">,
  ) {}

  async execute({
    actor,
    applicationId,
    deploymentId,
  }: RollbackApplicationCommand): Promise<DeploymentState> {
    const application = await this.applications.findById(applicationId);
    if (!application) throw applicationNotFound();
    assertCanOperate(await this.access.roleIn(actor.user, application.projectId));

    const target = await this.deployments.findById(deploymentId);
    // Another application's gets the same answer as none: the caller may have
    // no access to it, and must not run its image nor learn that it exists.
    if (!target?.belongsTo(application.id) || !target.imageName) {
      throw new DomainError(
        "BAD_REQUEST",
        "Target deployment has no image — it may have been cleaned up",
      );
    }
    const image = target.imageName;
    if (await this.runtime.isImageGone(application.serverId, image)) {
      throw new DomainError(
        "BAD_REQUEST",
        `Image "${image}" no longer exists on this server. ` +
          "It may have been cleaned up. Re-deploy from source to restore.",
      );
    }

    // It removes and recreates the same containers a deployment does, so the
    // two must never overlap.
    if (await this.queue.isBusy(application.id)) throw alreadyDeploying();
    const lock = await this.queue.tryLock(application.id);
    if (!lock) throw alreadyDeploying();

    try {
      const deployment = Deployment.rollback(application.id, target);
      await this.deployments.save(deployment);
      const started = deployment.toState();
      const domains = await this.domains.listByApplication(application.id);
      try {
        await this.run(application, deployment, image, domains);
      } catch (err) {
        await this.recordFailure(application, deployment, (err as Error).message);
        throw err;
      }

      await this.audit.record(actor, {
        action: "application.deploy",
        resourceType: "application",
        resourceId: application.id,
        resourceName: application.name,
        metadata: {
          rollback: true,
          targetDeploymentId: deploymentId,
          image,
          domainsRestored: domains.length,
        },
      });
      return started;
    } finally {
      await lock.release();
    }
  }

  private async run(
    application: Application,
    deployment: Deployment,
    image: string,
    domains: Domain[],
  ): Promise<void> {
    application.changeStatus("deploying");
    await this.applications.save(application);
    this.events.applicationChanged(application.id, "deploying");

    const { envVars } = application.toState();
    const environment = envVars ? this.secrets.openEnvironment(envVars) : {};
    await this.runtime.remove(application).catch(() => {});
    const containerId = await this.runtime.run({
      application,
      image,
      deploymentId: deployment.id,
      domains,
      environment,
    });

    application.runIn(containerId, image);
    await this.applications.save(application);
    deployment.succeed();
    await this.deployments.save(deployment);
    this.events.deploymentChanged(deployment.id, "success", {
      applicationId: application.id,
      containerId,
      rollback: true,
    });
    this.events.applicationChanged(application.id, "running");
  }

  private async recordFailure(
    application: Application,
    deployment: Deployment,
    error: string,
  ): Promise<void> {
    deployment.fail(error);
    await this.deployments.save(deployment);
    application.changeStatus("error");
    await this.applications.save(application);
    this.events.deploymentChanged(deployment.id, "failed", {
      applicationId: application.id,
      error,
    });
    this.events.applicationChanged(application.id, "error");
  }
}
