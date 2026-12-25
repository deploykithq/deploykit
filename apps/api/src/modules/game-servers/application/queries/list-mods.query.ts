import type { Actor } from "../../../../shared/application/actor";

export class ListModsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
  ) {}
}
