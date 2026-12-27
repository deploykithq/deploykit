import type { Actor } from "../../../../shared/application/actor";

export class DeleteUserCommand {
  constructor(
    public readonly actor: Actor,
    public readonly userId: string,
  ) {}
}
