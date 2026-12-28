import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate } from "@/shared/domain/project-role";
import { requireRole } from "@/modules/compose/application/find-stack";

import type { AuditLog } from "@/shared/application/audit.port";
import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { StackDomainRepository } from "@/modules/compose/domain/stack-domain.repository";
import type { RemoveStackDomainCommand } from "./remove-stack-domain.command";

export class RemoveStackDomainHandler {
  constructor(
    private readonly access: StackAccess,
    private readonly domains: StackDomainRepository,
    private readonly audit: AuditLog<"compose.remove_domain", "compose">,
  ) {}

  async execute({ actor, domainId }: RemoveStackDomainCommand): Promise<void> {
    const domain = await this.domains.findById(domainId);
    if (!domain) throw new DomainError("NOT_FOUND", "Domain not found");
    assertCanOperate(await requireRole(this.access, actor, domain.composeServiceId));

    await this.domains.delete(domainId);

    await this.audit.record(actor, {
      action: "compose.remove_domain",
      resourceType: "compose",
      resourceId: domain.composeServiceId,
      metadata: { domain: domain.domain },
    });
  }
}
