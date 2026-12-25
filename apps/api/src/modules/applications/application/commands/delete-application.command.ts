import type { Actor } from "../../../../shared/application/actor";

export class DeleteApplicationCommand {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
  ) {}
}
