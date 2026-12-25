import type { Actor } from "../../../../shared/application/actor";

export class DeployApplicationCommand {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
  ) {}
}
