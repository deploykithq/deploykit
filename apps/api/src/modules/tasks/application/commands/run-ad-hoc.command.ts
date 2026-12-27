import type { Actor } from "../../../../shared/application/actor";
import type { TaskTarget } from "../../domain/task-target";

export class RunAdHocCommand {
  constructor(
    public readonly actor: Actor,
    public readonly target: TaskTarget,
    public readonly command: string,
    public readonly timeoutSeconds: number,
  ) {}
}
