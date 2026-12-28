import { findOperable } from "@/modules/compose/application/find-stack";

import type { AuditLog } from "@/shared/application/audit.port";
import type { SecretBox } from "@/shared/domain/secret-box";
import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { StackRepository } from "@/modules/compose/domain/stack.repository";
import type { UpdateStackEnvironmentCommand } from "./update-stack-environment.command";

export class UpdateStackEnvironmentHandler {
  constructor(
    private readonly access: StackAccess,
    private readonly stacks: StackRepository,
    private readonly secrets: SecretBox,
    private readonly audit: AuditLog<"compose.update_env", "compose">,
  ) {}

  async execute({ actor, stackId, variables }: UpdateStackEnvironmentCommand): Promise<void> {
    const stack = await findOperable(this.access, this.stacks, actor, stackId);
    stack.replaceEnvironment(this.secrets.sealEnvironment(variables));
    await this.stacks.save(stack);

    await this.audit.record(actor, {
      action: "compose.update_env",
      resourceType: "compose",
      resourceId: stack.id,
      resourceName: stack.name,
      metadata: { keys: Object.keys(variables) },
    });
  }
}
