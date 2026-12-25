import type { Actor } from "../../../../shared/application/actor";

export class DeployBranchCommand {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
    public readonly branch: string,
  ) {}
}
