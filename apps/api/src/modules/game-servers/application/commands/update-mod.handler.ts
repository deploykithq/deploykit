import { canPin, pickVersion, pinTo } from "../../domain/mod";
import { findMod } from "../find-mod";

import type { GameServer } from "../../domain/game-server.entity";
import type { Mod } from "../../domain/mod";
import type { ModCatalog } from "../../domain/mod-catalog";
import type { ModRepository } from "../../domain/mod.repository";
import type { GameServerAudit } from "../game-server-audit";
import type { GameServerFinder } from "../game-server-finder";
import type { UpdateModCommand } from "./update-mod.command";

/** Enables or disables a mod, or moves it to another version. */
export class UpdateModHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly mods: ModRepository,
    private readonly catalog: ModCatalog,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId, modId, changes }: UpdateModCommand): Promise<Mod> {
    const server = await this.finder.findModdable(actor, serverId);
    const mod = await findMod(this.mods, server, modId);
    const { enabled, versionId } = changes;
    const updated = await this.mods.update(mod.id, {
      ...(enabled !== undefined ? { enabled } : {}),
      ...(versionId !== undefined && canPin(mod.source)
        ? await this.pin(server, mod, versionId)
        : {}),
    });
    await this.audit.record(actor, server, "game_server.mod_update", {
      name: updated.name,
      enabled: updated.enabled,
      version: updated.versionLabel,
    });
    return updated;
  }

  private async pin(server: GameServer, mod: Mod, versionId: string) {
    const { source, projectId, name } = mod;
    const filter = await this.catalog.filterFor(server);
    const versions = await this.catalog.versionsOf(server.game, source, projectId, filter);
    return pinTo(pickVersion(versions, versionId, name, filter));
  }
}
