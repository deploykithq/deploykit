import type { Actor } from "@/shared/application/actor";
import type { NewTask } from "@/modules/tasks/domain/task.entity";

export class CreateTaskCommand {
  constructor(
    public readonly actor: Actor,
    public readonly input: NewTask,
  ) {}
}
