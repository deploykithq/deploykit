import type { Actor } from "@/shared/application/actor";
import type { TaskChanges } from "@/modules/tasks/domain/task.entity";

export class UpdateTaskCommand {
  constructor(
    public readonly actor: Actor,
    public readonly taskId: string,
    public readonly changes: TaskChanges,
  ) {}
}
