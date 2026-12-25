import type { Actor } from "../../../../shared/application/actor";

export class UpdateStackEnvironmentCommand {
  constructor(
    public readonly actor: Actor,
    public readonly stackId: string,
    public readonly variables: Record<string, string>,
  ) {}
}
