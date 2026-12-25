import type { Actor } from "../../../../shared/application/actor";

export class DeleteStackCommand {
  constructor(
    public readonly actor: Actor,
    public readonly stackId: string,
  ) {}
}
