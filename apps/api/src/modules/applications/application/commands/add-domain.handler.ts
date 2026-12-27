import { assertCanOperate } from "@/shared/domain/project-role";
import { createDomain } from "@/modules/applications/domain/domain";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { Domain } from "@/modules/applications/domain/domain";
import type { DomainRepository } from "@/modules/applications/domain/domain.repository";
import type { MaintenancePage } from "@/modules/applications/domain/maintenance-page";
import type { AddDomainCommand } from "./add-domain.command";

export class AddDomainHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly domains: DomainRepository,
    private readonly page: MaintenancePage,
    private readonly audit: AuditLog<"application.add_domain", "application">,
  ) {}

  async execute({ actor, input }: AddDomainCommand): Promise<Domain> {
    assertCanOperate(await this.access.roleOn(actor.user, input.applicationId));

    const domain = createDomain(input);
    await this.domains.add(domain);
    const application = await this.applications.findById(input.applicationId);
    if (application) {
      await this.page.sync(application, await this.domains.listByApplication(application.id));
    }

    await this.audit.record(actor, {
      action: "application.add_domain",
      resourceType: "application",
      resourceId: input.applicationId,
      resourceName: application?.name,
      metadata: { domain: domain.domain, https: domain.https },
    });
    return domain;
  }
}
