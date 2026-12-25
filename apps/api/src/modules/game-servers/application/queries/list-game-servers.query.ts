import type { Actor } from "../../../../shared/application/actor";

export class ListGameServersQuery {
  constructor(
    public readonly actor: Actor,
    public readonly projectId: string,
  ) {}
}
