import type { BackupArchives } from "@/modules/game-servers/domain/backup-archives";
import type { GameBackupRepository } from "@/modules/game-servers/domain/game-backup.repository";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";

/** Failed ones are kept for a while, for the user to see why. */
const FAILED_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

/** Deletes the backups over the limit of their server, oldest first. */
export class BackupRetention {
  constructor(
    private readonly servers: GameServerRepository,
    private readonly backups: GameBackupRepository,
    private readonly archives: BackupArchives,
  ) {}

  /**
   * Not while a restore is pending: its safety backup would push out the
   * oldest one, which may be the very one to restore. The restore calls it
   * after, with `restored`.
   */
  async apply(serverId: string, { restored = false } = {}): Promise<void> {
    const server = await this.servers.findById(serverId);
    if (!server || (server.status === "restoring" && !restored)) return;

    const backups = await this.backups.listOf(serverId);
    const good = backups.filter((backup) => backup.status === "success");
    const oldest = Date.now() - FAILED_KEPT_MS;
    const expired = backups.filter(
      (backup) => backup.status === "failed" && backup.startedAt.getTime() < oldest,
    );
    for (const backup of [...good.slice(server.backupRetention), ...expired]) {
      await this.archives.delete(backup);
      await this.backups.delete(backup.id);
    }
  }
}
