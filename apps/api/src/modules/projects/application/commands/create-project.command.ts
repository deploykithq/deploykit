import type { Actor } from "../../../../shared/application/actor";

export class CreateProjectCommand {
  constructor(
    public readonly actor: Actor,
    public readonly name: string,
    public readonly description?: string,
  ) {}
}
