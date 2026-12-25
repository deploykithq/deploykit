import type { Actor } from "../../../../shared/application/actor";

export class StopApplicationCommand {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
  ) {}
}
