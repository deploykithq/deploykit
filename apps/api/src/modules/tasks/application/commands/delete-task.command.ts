import type { Actor } from "../../../../shared/application/actor";

export class DeleteTaskCommand {
  constructor(
    public readonly actor: Actor,
    public readonly taskId: string,
  ) {}
}
