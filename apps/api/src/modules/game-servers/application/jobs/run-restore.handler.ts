import { assertRestorable } from "@/modules/game-servers/domain/game-backup";
import { refusalAfter } from "@/modules/game-servers/domain/safety-backup";

import type { GameBackupRepository } from "@/modules/game-servers/domain/game-backup.repository";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { WorldArchives } from "@/modules/game-servers/domain/world-archives";
import type { BackupRetention } from "./backup-retention";
import type { JobReporter } from "./job-reporter";

/**
 * Puts a backup back, and starts the server again if it was running. If its
 * safety backup failed, what there is now would be lost for good, so nothing
 * is touched: whoever does not mind can ask for a restore without one.
 */
export class RunRestoreHandler {
  constructor(
    private readonly servers: GameServerRepository,
    private readonly backups: GameBackupRepository,
    private readonly runtime: GameServerRuntime,
    private readonly archives: WorldArchives,
    private readonly retention: BackupRetention,
    private readonly reporter: JobReporter,
  ) {}

  async execute(serverId: string, backupId: string, safetyBackupId?: string): Promise<void> {
    const server = await this.servers.findById(serverId);
    if (!server) return; // Deleted since.

    if (safetyBackupId) {
      const safety = await this.backups.find(serverId, safetyBackupId);
      const refusal = safety
        ? refusalAfter(safety, "nothing was restored")
        : "The safety backup is missing";
      if (refusal) await this.reporter.refuse(server, refusal);
    }

    await this.reporter.attempt(server, "Restore", async () => {
      const backup = await this.backups.find(serverId, backupId);
      assertRestorable(backup);
      await this.archives.assertPresent(backup);

      const wasRunning = await this.runtime.isRunning(server);
      await this.runtime.setStatus(server, "restoring");
      await this.runtime.halt(server);
      await this.archives.restore(server, backup);
      if (wasRunning) await this.runtime.start(server);
      else await this.runtime.setStatus(server, "stopped");
    });
    await this.retention.apply(serverId, { restored: true });
  }
}
