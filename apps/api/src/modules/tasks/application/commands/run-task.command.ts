import type { Actor } from "../../../../shared/application/actor";

export class RunTaskCommand {
  constructor(
    public readonly actor: Actor,
    public readonly taskId: string,
  ) {}
}
