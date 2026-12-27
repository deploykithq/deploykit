import { findMod } from "@/modules/game-servers/application/find-mod";

import type { ModRepository } from "@/modules/game-servers/domain/mod.repository";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { RemoveModCommand } from "./remove-mod.command";

export class RemoveModHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly mods: ModRepository,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId, modId }: RemoveModCommand): Promise<void> {
    const server = await this.finder.findModdable(actor, serverId);
    const mod = await findMod(this.mods, server, modId);
    await this.mods.delete(mod.id);
    await this.audit.record(actor, server, "game_server.mod_remove", {
      name: mod.name,
      source: mod.source,
    });
  }
}
