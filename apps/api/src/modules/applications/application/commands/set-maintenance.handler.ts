import { assertCanOperate, canView } from "@/shared/domain/project-role";
import { applicationNotFound } from "@/modules/applications/application/find-application";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { PublicApplication } from "@/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { DomainRepository } from "@/modules/applications/domain/domain.repository";
import type { MaintenancePage } from "@/modules/applications/domain/maintenance-page";
import type { SetMaintenanceCommand } from "./set-maintenance.command";

export class SetMaintenanceHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly domains: DomainRepository,
    private readonly page: MaintenancePage,
    private readonly audit: AuditLog<
      "application.maintenance_enable" | "application.maintenance_disable",
      "application"
    >,
  ) {}

  async execute({
    actor,
    applicationId,
    enabled,
    message,
  }: SetMaintenanceCommand): Promise<PublicApplication> {
    const role = await this.access.roleOn(actor.user, applicationId);
    if (!canView(role)) throw applicationNotFound();
    assertCanOperate(role);
    const application = await this.applications.findById(applicationId);
    if (!application) throw applicationNotFound();

    // The page first: the application must not claim to be closed when it is not.
    if (enabled) {
      const domains = await this.domains.listByApplication(applicationId);
      application.close(message, domains.length);
      await this.page.show(application, domains);
    } else {
      application.reopen();
      await this.page.hide(application);
    }
    await this.applications.save(application);

    await this.audit.record(actor, {
      action: enabled ? "application.maintenance_enable" : "application.maintenance_disable",
      resourceType: "application",
      resourceId: application.id,
      resourceName: application.name,
    });
    return application.toPublic();
  }
}
