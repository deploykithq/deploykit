import { findOperable } from "@/modules/compose/application/find-stack";

import type { AuditLog } from "@/shared/application/audit.port";
import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { StackRuntime } from "@/modules/compose/domain/stack-runtime";
import type { StackRepository } from "@/modules/compose/domain/stack.repository";
import type { RunStackCommand, StackAction } from "./run-stack.command";

/** Stops, starts or restarts the containers a stack already has. */
export class RunStackHandler {
  constructor(
    private readonly access: StackAccess,
    private readonly stacks: StackRepository,
    private readonly runtime: StackRuntime,
    private readonly audit: AuditLog<`compose.${StackAction}`, "compose">,
  ) {}

  async execute({ actor, stackId, action }: RunStackCommand): Promise<void> {
    const stack = await findOperable(this.access, this.stacks, actor, stackId);
    await this.runtime[action](stack);
    stack.changeStatus(action === "stop" ? "stopped" : "running");
    await this.stacks.save(stack);

    await this.audit.record(actor, {
      action: `compose.${action}`,
      resourceType: "compose",
      resourceId: stack.id,
      resourceName: stack.name,
    });
  }
}
