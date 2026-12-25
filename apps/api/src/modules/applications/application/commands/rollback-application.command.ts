import type { Actor } from "../../../../shared/application/actor";

export class RollbackApplicationCommand {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
    public readonly deploymentId: string,
  ) {}
}
