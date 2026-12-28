import { assertIsAdmin } from "@/shared/domain/project-role";
import { applicationNotFound } from "@/modules/applications/application/find-application";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { ApplicationRuntime } from "@/modules/applications/domain/application-runtime";
import type { Application } from "@/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { MaintenancePage } from "@/modules/applications/domain/maintenance-page";
import type { DeleteApplicationCommand } from "./delete-application.command";

export class DeleteApplicationHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly runtime: ApplicationRuntime,
    private readonly page: MaintenancePage,
    private readonly audit: AuditLog<"application.delete", "application">,
  ) {}

  async execute({ actor, applicationId }: DeleteApplicationCommand): Promise<void> {
    const application = await this.applications.findById(applicationId);
    if (!application) throw applicationNotFound();
    assertIsAdmin(await this.access.roleIn(actor.user, application.projectId));

    // Nothing else would ever remove its previews: once it is gone, closing
    // their pull requests no longer finds them.
    const previews = await this.applications.findPreviewsOf(applicationId);
    for (const preview of previews) await this.remove(preview);
    await this.remove(application);

    await this.audit.record(actor, {
      action: "application.delete",
      resourceType: "application",
      resourceId: application.id,
      resourceName: application.name,
      metadata: { previewsDeleted: previews.length },
    });
  }

  /** Best effort: a container that is already gone must not keep the application. */
  private async remove(application: Application): Promise<void> {
    await this.runtime.remove(application).catch(() => {});
    await this.page.hide(application).catch(() => {});
    await this.applications.delete(application.id);
  }
}
