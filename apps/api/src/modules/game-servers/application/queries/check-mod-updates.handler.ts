import { canPin, newestVersion } from "@/modules/game-servers/domain/mod";
import { limitCatalog } from "@/modules/game-servers/application/rate-limiter";

import type { ModCatalog } from "@/modules/game-servers/domain/mod-catalog";
import type { ModRepository } from "@/modules/game-servers/domain/mod.repository";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { RateLimiter } from "@/modules/game-servers/application/rate-limiter";
import type { CheckModUpdatesQuery } from "./check-mod-updates.query";

export interface ModUpdate {
  modId: string;
  versionId: string;
  label: string;
}

/** The mods pinned to a version that is no longer the newest that fits. */
export class CheckModUpdatesHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly limiter: RateLimiter,
    private readonly mods: ModRepository,
    private readonly catalog: ModCatalog,
  ) {}

  async execute({ actor, serverId }: CheckModUpdatesQuery): Promise<ModUpdate[]> {
    const { server } = await this.finder.find(actor, serverId, "view");
    server.assertSupportsMods();
    await limitCatalog(this.limiter, actor, "mod-updates");

    const filter = await this.catalog.filterFor(server);
    const updates: ModUpdate[] = [];
    for (const { id, source, projectId, versionId } of await this.mods.listOf(server.id)) {
      if (!canPin(source)) continue;
      // One mod that cannot be looked up must not hide the others' updates.
      const versions = await this.catalog
        .versionsOf(server.game, source, projectId, filter)
        .catch(() => []);
      const newest = newestVersion(versions);
      if (newest && newest.id !== versionId) {
        updates.push({ modId: id, versionId: newest.id, label: newest.label });
      }
    }
    return updates;
  }
}
