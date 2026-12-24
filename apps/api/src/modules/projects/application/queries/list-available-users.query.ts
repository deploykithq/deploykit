import type { Actor } from "../../../../shared/application/actor";

/** Users that can still be added to the project. */
export class ListAvailableUsersQuery {
  constructor(
    public readonly actor: Actor,
    public readonly projectId: string,
  ) {}
}
