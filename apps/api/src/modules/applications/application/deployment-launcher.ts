import { DomainError } from "@/shared/domain/errors";

import type { Application } from "@/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { DeploymentQueue } from "@/modules/applications/domain/deployment-queue";
import type { Deployment } from "@/modules/applications/domain/deployment.entity";
import type { DeploymentRepository } from "@/modules/applications/domain/deployment.repository";

export const alreadyDeploying = () =>
  new DomainError("CONFLICT", "A deployment is already in progress for this application");

/** Hands a deployment to the worker, unless one is already under way. */
export class DeploymentLauncher {
  constructor(
    private readonly applications: ApplicationRepository,
    private readonly deployments: DeploymentRepository,
    private readonly queue: DeploymentQueue,
  ) {}

  async launch(application: Application, deployment: Deployment, branch?: string): Promise<void> {
    if (await this.queue.isBusy(application.id)) throw alreadyDeploying();

    await this.deployments.save(deployment);
    application.changeStatus("building");
    await this.applications.save(application);
    await this.queue.add({
      deploymentId: deployment.id,
      applicationId: application.id,
      ...(branch !== undefined && { branch }),
    });
  }
}
