import type { Actor } from "@/shared/application/actor";
import type { TaskTarget } from "@/modules/tasks/domain/task-target";

export class ListRunsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly target: TaskTarget,
    public readonly limit: number,
    public readonly taskId?: string,
  ) {}
}
