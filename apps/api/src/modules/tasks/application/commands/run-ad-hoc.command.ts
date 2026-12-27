import type { Actor } from "@/shared/application/actor";
import type { TaskTarget } from "@/modules/tasks/domain/task-target";

export class RunAdHocCommand {
  constructor(
    public readonly actor: Actor,
    public readonly target: TaskTarget,
    public readonly command: string,
    public readonly timeoutSeconds: number,
  ) {}
}
