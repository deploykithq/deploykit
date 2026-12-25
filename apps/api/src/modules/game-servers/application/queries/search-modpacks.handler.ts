import { findGame } from "../find-game";
import { limitCatalog } from "../rate-limiter";

import type { GameCatalog } from "../../domain/game-catalog";
import type { ModCatalog, ModSearchResult } from "../../domain/mod-catalog";
import type { RateLimiter } from "../rate-limiter";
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
