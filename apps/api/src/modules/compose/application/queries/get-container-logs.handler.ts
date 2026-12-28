import { DomainError } from "@/shared/domain/errors";
import { findStack, requireRole } from "@/modules/compose/application/find-stack";

import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { StackRuntime } from "@/modules/compose/domain/stack-runtime";
import type { StackRepository } from "@/modules/compose/domain/stack.repository";
import type { GetContainerLogsQuery } from "./get-container-logs.query";

export class GetContainerLogsHandler {
  constructor(
    private readonly access: StackAccess,
    private readonly stacks: StackRepository,
    private readonly runtime: StackRuntime,
  ) {}

  async execute({
    actor,
    stackId,
    containerId,
    tail,
  }: GetContainerLogsQuery): Promise<{ logs: string }> {
    await requireRole(this.access, actor, stackId);
    const stack = await findStack(this.stacks, stackId);
    const containers = await this.runtime.containersOf(stack).catch(() => null);
    if (!containers) return { logs: "" };

    // Or a member of any project could read any container of the server.
    if (!containers.some(({ id }) => id === containerId)) {
      throw new DomainError("NOT_FOUND", "Container not found in this stack");
    }
    return { logs: await this.runtime.logsOf(stack, containerId, tail).catch(() => "") };
  }
}
