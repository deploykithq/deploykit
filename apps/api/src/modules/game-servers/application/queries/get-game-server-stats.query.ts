import type { Actor } from "../../../../shared/application/actor";

export class GetGameServerStatsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
  ) {}
}
