import { assertCanOperate } from "@/shared/domain/project-role";
import { Deployment } from "@/modules/applications/domain/deployment.entity";
import { applicationNotFound } from "@/modules/applications/application/find-application";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { DeploymentState } from "@/modules/applications/domain/deployment.entity";
import type { DeploymentLauncher } from "@/modules/applications/application/deployment-launcher";
import type { DeployApplicationCommand } from "./deploy-application.command";

export class DeployApplicationHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly launcher: DeploymentLauncher,
    private readonly audit: AuditLog<"application.deploy", "application">,
  ) {}

  async execute({ actor, applicationId }: DeployApplicationCommand): Promise<DeploymentState> {
    const application = await this.applications.findById(applicationId);
    if (!application) throw applicationNotFound();
    assertCanOperate(await this.access.roleIn(actor.user, application.projectId));

    const deployment = Deployment.queue(application.id);
    await this.launcher.launch(application, deployment);

    await this.audit.record(actor, {
      action: "application.deploy",
      resourceType: "application",
      resourceId: application.id,
      resourceName: application.name,
      metadata: { deploymentId: deployment.id, branch: application.toState().branch },
    });
    return deployment.toState();
  }
}
