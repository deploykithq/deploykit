import type { Actor } from "../../../../shared/application/actor";

export class ListModSourcesQuery {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
  ) {}
}
