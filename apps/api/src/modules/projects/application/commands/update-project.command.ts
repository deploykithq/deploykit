import type { Actor } from "../../../../shared/application/actor";

export class UpdateProjectCommand {
  constructor(
    public readonly actor: Actor,
    public readonly projectId: string,
    public readonly details: { name?: string; description?: string },
  ) {}
}
