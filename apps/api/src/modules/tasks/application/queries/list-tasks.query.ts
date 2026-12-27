import type { Actor } from "../../../../shared/application/actor";
import type { TaskTarget } from "../../domain/task-target";

export class ListTasksQuery {
  constructor(
    public readonly actor: Actor,
    public readonly target: TaskTarget,
  ) {}
}
