import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate } from "@/shared/domain/project-role";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { ApplicationRuntime } from "@/modules/applications/domain/application-runtime";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { StopApplicationCommand } from "./stop-application.command";

export class StopApplicationHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly runtime: ApplicationRuntime,
    private readonly audit: AuditLog<"application.stop", "application">,
  ) {}

  async execute({ actor, applicationId }: StopApplicationCommand): Promise<void> {
    const application = await this.applications.findById(applicationId);
    if (!application?.containerId) {
      throw new DomainError("BAD_REQUEST", "No container to stop");
    }
    assertCanOperate(await this.access.roleIn(actor.user, application.projectId));

    await this.runtime.stop(application);
    application.changeStatus("stopped");
    await this.applications.save(application);

    await this.audit.record(actor, {
      action: "application.stop",
      resourceType: "application",
      resourceId: application.id,
      resourceName: application.name,
    });
  }
}
