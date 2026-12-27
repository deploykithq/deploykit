import { findGame } from "@/modules/game-servers/application/find-game";
import { limitCatalog } from "@/modules/game-servers/application/rate-limiter";

import type { GameCatalog } from "@/modules/game-servers/domain/game-catalog";
import type { ModCatalog, ModSearchResult } from "@/modules/game-servers/domain/mod-catalog";
import type { RateLimiter } from "@/modules/game-servers/application/rate-limiter";
import type { SearchModpacksQuery } from "./search-modpacks.query";

export class SearchModpacksHandler {
  constructor(
    private readonly limiter: RateLimiter,
    private readonly games: GameCatalog,
    private readonly mods: ModCatalog,
  ) {}

  async execute({ actor, gameId, search }: SearchModpacksQuery): Promise<ModSearchResult> {
    await limitCatalog(this.limiter, actor, "mod-search");
    return this.mods.searchModpacks(await findGame(this.games, gameId), search);
  }
}
