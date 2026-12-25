import { limitCatalog } from "../rate-limiter";

import type { ModCatalog, ModSearchResult } from "../../domain/mod-catalog";
import type { GameServerFinder } from "../game-server-finder";
import type { RateLimiter } from "../rate-limiter";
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
