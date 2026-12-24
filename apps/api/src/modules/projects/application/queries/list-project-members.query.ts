import type { Actor } from "../../../../shared/application/actor";

export class ListProjectMembersQuery {
  constructor(
    public readonly actor: Actor,
    public readonly projectId: string,
  ) {}
}
