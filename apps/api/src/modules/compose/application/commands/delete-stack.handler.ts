import { assertIsAdmin } from "@/shared/domain/project-role";
import { findStack, requireRole } from "@/modules/compose/application/find-stack";

import type { AuditLog } from "@/shared/application/audit.port";
import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { StackRuntime } from "@/modules/compose/domain/stack-runtime";
import type { StackRepository } from "@/modules/compose/domain/stack.repository";
import type { DeleteStackCommand } from "./delete-stack.command";

/** Cannot be undone: the volumes go too. */
export class DeleteStackHandler {
  constructor(
    private readonly access: StackAccess,
    private readonly stacks: StackRepository,
    private readonly runtime: StackRuntime,
    private readonly audit: AuditLog<"compose.delete", "compose">,
  ) {}

  async execute({ actor, stackId }: DeleteStackCommand): Promise<void> {
    assertIsAdmin(await requireRole(this.access, actor, stackId));
    const stack = await findStack(this.stacks, stackId);

    try {
      await this.runtime.remove(stack);
    } catch (err) {
      // It may never have been deployed, or its server may be gone: neither
      // must keep the stack in the panel for ever.
      console.warn(`[compose] Teardown of "${stack.name}" reported: ${(err as Error).message}`);
    }
    await this.stacks.delete(stackId);

    await this.audit.record(actor, {
      action: "compose.delete",
      resourceType: "compose",
      resourceId: stack.id,
      resourceName: stack.name,
    });
  }
}
