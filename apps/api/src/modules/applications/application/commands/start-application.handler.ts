import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate } from "@/shared/domain/project-role";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { ApplicationRuntime } from "@/modules/applications/domain/application-runtime";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { StartApplicationCommand } from "./start-application.command";

export class StartApplicationHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly runtime: ApplicationRuntime,
    private readonly audit: AuditLog<"application.start", "application">,
  ) {}

  async execute({ actor, applicationId }: StartApplicationCommand): Promise<void> {
    const application = await this.applications.findById(applicationId);
    if (!application?.containerId) {
      throw new DomainError("BAD_REQUEST", "No container to start");
    }
    assertCanOperate(await this.access.roleIn(actor.user, application.projectId));

    await this.runtime.start(application);
    application.changeStatus("running");
    await this.applications.save(application);

    await this.audit.record(actor, {
      action: "application.start",
      resourceType: "application",
      resourceId: application.id,
      resourceName: application.name,
    });
  }
}
