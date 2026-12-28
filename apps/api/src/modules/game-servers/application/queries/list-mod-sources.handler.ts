import { findGame } from "@/modules/game-servers/application/find-game";

import type { GameCatalog } from "@/modules/game-servers/domain/game-catalog";
import type { ModCatalog, ModSourceStatus } from "@/modules/game-servers/domain/mod-catalog";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { ListModSourcesQuery } from "./list-mod-sources.query";

/** Where a game's mods can come from, and whether each source works now. */
export class ListModSourcesHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly games: GameCatalog,
    private readonly mods: ModCatalog,
  ) {}

  async execute({ actor, serverId }: ListModSourcesQuery): Promise<ModSourceStatus[]> {
    const { server } = await this.finder.find(actor, serverId, "view");
    return this.mods.sourcesOf(server.game);
  }

  /** Before there is a server. The catalogue is public. */
  async forGame(gameId: string): Promise<ModSourceStatus[]> {
    return this.mods.sourcesOf(await findGame(this.games, gameId));
  }
}
