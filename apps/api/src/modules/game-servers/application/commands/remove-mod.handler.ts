import { findMod } from "../find-mod";

import type { ModRepository } from "../../domain/mod.repository";
import type { GameServerAudit } from "../game-server-audit";
import type { GameServerFinder } from "../game-server-finder";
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
