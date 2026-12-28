import { assertCanOperate } from "@/shared/domain/project-role";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { DomainRepository } from "@/modules/applications/domain/domain.repository";
import type { MaintenancePage } from "@/modules/applications/domain/maintenance-page";
import type { RemoveDomainCommand } from "./remove-domain.command";

export class RemoveDomainHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly domains: DomainRepository,
    private readonly page: MaintenancePage,
    private readonly audit: AuditLog<"application.remove_domain", "application">,
  ) {}

  async execute({ actor, domainId }: RemoveDomainCommand): Promise<void> {
    const domain = await this.domains.findById(domainId);
    const application = domain ? await this.applications.findById(domain.applicationId) : null;
    if (domain) assertCanOperate(await this.access.roleOn(actor.user, domain.applicationId));

    await this.domains.delete(domainId);
    if (application) {
      await this.page.sync(application, await this.domains.listByApplication(application.id));
    }

    await this.audit.record(actor, {
      action: "application.remove_domain",
      resourceType: "application",
      resourceId: domain?.applicationId,
      resourceName: application?.name,
      metadata: { domain: domain?.domain },
    });
  }
}
