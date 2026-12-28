import type { ContainerStats } from "@/shared/domain/container-stats";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { GetGameServerStatsQuery } from "./get-game-server-stats.query";

export class GetGameServerStatsHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly runtime: GameServerRuntime,
  ) {}

  async execute({ actor, serverId }: GetGameServerStatsQuery): Promise<ContainerStats | null> {
    const { server } = await this.finder.find(actor, serverId, "view");
    return this.runtime.statsOf(server);
  }
}
