import type { Actor } from "../../../../shared/application/actor";

export class ListStacksQuery {
  constructor(
    public readonly actor: Actor,
    public readonly projectId?: string,
  ) {}
}
