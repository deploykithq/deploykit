import type { Actor } from "../../../../shared/application/actor";

export class StartApplicationCommand {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
  ) {}
}
