import { refusalAfter } from "@/modules/game-servers/domain/safety-backup";

import type { GameBackupRepository } from "@/modules/game-servers/domain/game-backup.repository";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { ModCatalog } from "@/modules/game-servers/domain/mod-catalog";
import type { JobReporter } from "./job-reporter";

/**
 * Builds the server with its list of mods as it is now, not as it was when it
 * was asked for. It may take mods away by now, and so need a safety backup it
 * did not need then.
 */
export class RunApplyModsHandler {
  constructor(
    private readonly servers: GameServerRepository,
    private readonly backups: GameBackupRepository,
    private readonly catalog: ModCatalog,
    private readonly runtime: GameServerRuntime,
    private readonly reporter: JobReporter,
  ) {}

  async execute(serverId: string, backupId?: string): Promise<void> {
    const server = await this.servers.findById(serverId);
    if (!server) return; // Deleted since.

    const { destructive } = await this.catalog.pendingChanges(server);
    if (destructive) {
      const backup = backupId ? await this.backups.find(serverId, backupId) : null;
      const refusal = backup
        ? refusalAfter(backup, "the mod changes were not applied")
        : "The pending changes now remove mods or change the modpack. Apply them again so a safety backup runs first.";
      if (refusal) await this.reporter.refuse(server, refusal);
    }
    await this.reporter.attempt(server, "Applying mods", async () => {
      await this.runtime.rebuild(server, server, "current mods");
    });
  }
}
