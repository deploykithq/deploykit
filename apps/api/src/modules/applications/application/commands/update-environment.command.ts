import type { Actor } from "../../../../shared/application/actor";

export class UpdateEnvironmentCommand {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
    public readonly variables: Record<string, string>,
  ) {}
}
