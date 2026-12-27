import { DomainError } from "@/shared/domain/errors";
import { findGame } from "@/modules/game-servers/application/find-game";
import { limitCatalog } from "@/modules/game-servers/application/rate-limiter";

import type { GameCatalog } from "@/modules/game-servers/domain/game-catalog";
import type { ModVersion } from "@/modules/game-servers/domain/mod";
import type { ModCatalog } from "@/modules/game-servers/domain/mod-catalog";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { RateLimiter } from "@/modules/game-servers/application/rate-limiter";
import type { ListModVersionsQuery } from "./list-mod-versions.query";

export class ListModVersionsHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly limiter: RateLimiter,
    private readonly games: GameCatalog,
    private readonly mods: ModCatalog,
  ) {}

  async execute({ actor, input }: ListModVersionsQuery): Promise<ModVersion[]> {
    const { serverId, gameId, source, projectId, kind } = input;
    await limitCatalog(this.limiter, actor, "mod-versions");
    if (serverId) {
      const { server } = await this.finder.find(actor, serverId, "view");
      server.assertSupportsMods();
      // A modpack brings its own version of the game.
      const filter = kind === "modpack" ? null : await this.mods.filterFor(server, kind);
      return this.mods.versionsOf(server.game, source, projectId, filter);
    }
    if (!gameId) throw new DomainError("BAD_REQUEST", "id or gameId is required");
    return this.mods.versionsOf(await findGame(this.games, gameId), source, projectId, null);
  }
}
