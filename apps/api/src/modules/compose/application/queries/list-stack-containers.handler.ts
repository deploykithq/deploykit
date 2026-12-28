import { findStack, requireRole } from "@/modules/compose/application/find-stack";

import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { StackContainer, StackRuntime } from "@/modules/compose/domain/stack-runtime";
import type { StackRepository } from "@/modules/compose/domain/stack.repository";
import type { ListStackContainersQuery } from "./list-stack-containers.query";

export class ListStackContainersHandler {
  constructor(
    private readonly access: StackAccess,
    private readonly stacks: StackRepository,
    private readonly runtime: StackRuntime,
  ) {}

  async execute({ actor, stackId }: ListStackContainersQuery): Promise<StackContainer[]> {
    await requireRole(this.access, actor, stackId);
    const stack = await findStack(this.stacks, stackId);
    // One that was never deployed has none.
    return this.runtime.containersOf(stack).catch(() => []);
  }
}
