import type { Actor } from "../../../../shared/application/actor";

/** The actor must already be known to be a global admin (`adminProcedure`). */
export class DeleteProjectCommand {
  constructor(
    public readonly actor: Actor,
    public readonly projectId: string,
  ) {}
}
