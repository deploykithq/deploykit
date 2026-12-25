import { assertCanOperate } from "../../../../shared/domain/project-role";
import { Stack } from "../../domain/stack.entity";

import type { AuditLog } from "../../../../shared/application/audit.port";
import type { ComposeFiles } from "../../domain/compose-files";
import type { StackAccess } from "../../domain/stack-access";
import type { PublicStack } from "../../domain/stack.entity";
import type { StackRepository } from "../../domain/stack.repository";
import type { CreateStackCommand } from "./create-stack.command";

export class CreateStackHandler {
  constructor(
    private readonly access: StackAccess,
    private readonly stacks: StackRepository,
    private readonly files: ComposeFiles,
    private readonly audit: AuditLog<"compose.create", "compose">,
  ) {}

  async execute({ actor, input }: CreateStackCommand): Promise<PublicStack> {
    assertCanOperate(await this.access.roleIn(actor.user, input.projectId));
    this.files.servicesOf(input.composeFile);

    const stack = Stack.create(input);
    await this.stacks.save(stack);

    await this.audit.record(actor, {
      action: "compose.create",
      resourceType: "compose",
      resourceId: stack.id,
      resourceName: stack.name,
      metadata: { projectId: stack.projectId, sourceType: "raw" },
    });
    return stack.toPublic();
  }
}
