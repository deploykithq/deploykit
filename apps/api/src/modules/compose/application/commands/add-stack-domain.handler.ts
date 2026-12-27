import { assertServiceExists, createStackDomain } from "@/modules/compose/domain/stack-domain";
import { findOperable } from "@/modules/compose/application/find-stack";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ComposeFiles } from "@/modules/compose/domain/compose-files";
import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { StackDomain } from "@/modules/compose/domain/stack-domain";
import type { StackDomainRepository } from "@/modules/compose/domain/stack-domain.repository";
import type { StackRepository } from "@/modules/compose/domain/stack.repository";
import type { AddStackDomainCommand } from "./add-stack-domain.command";

export class AddStackDomainHandler {
  constructor(
    private readonly access: StackAccess,
    private readonly stacks: StackRepository,
    private readonly domains: StackDomainRepository,
    private readonly files: ComposeFiles,
    private readonly audit: AuditLog<"compose.add_domain", "compose">,
  ) {}

  async execute({ actor, stackId, input }: AddStackDomainCommand): Promise<StackDomain> {
    const stack = await findOperable(this.access, this.stacks, actor, stackId);
    assertServiceExists(input.serviceName, this.files.servicesOf(stack.composeFile));
    const domain = createStackDomain(stack.id, input);
    await this.domains.add([domain]);

    await this.audit.record(actor, {
      action: "compose.add_domain",
      resourceType: "compose",
      resourceId: stack.id,
      resourceName: stack.name,
      metadata: { domain: domain.domain, serviceName: domain.serviceName },
    });
    return domain;
  }
}
