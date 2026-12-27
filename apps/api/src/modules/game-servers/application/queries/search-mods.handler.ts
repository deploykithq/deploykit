import { limitCatalog } from "@/modules/game-servers/application/rate-limiter";

import type { ModCatalog, ModSearchResult } from "@/modules/game-servers/domain/mod-catalog";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { RateLimiter } from "@/modules/game-servers/application/rate-limiter";
import type { SearchModsQuery } from "./search-mods.query";

export class SearchModsHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly limiter: RateLimiter,
    private readonly mods: ModCatalog,
  ) {}

  async execute({ actor, serverId, search }: SearchModsQuery): Promise<ModSearchResult> {
    const { server } = await this.finder.find(actor, serverId, "view");
    server.assertSupportsMods();
    await limitCatalog(this.limiter, actor, "mod-search");
    return this.mods.search(server, search);
  }
}
