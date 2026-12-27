import {
  beginBackup,
  completeBackup,
  createBackup,
  failBackup,
} from "@/modules/game-servers/domain/game-backup";

import type { BackupNews } from "@/modules/game-servers/domain/backup-news";
import type { BackupTrigger, GameBackup } from "@/modules/game-servers/domain/game-backup";
import type { GameBackupRepository } from "@/modules/game-servers/domain/game-backup.repository";
import type { GameConsole } from "@/modules/game-servers/domain/game-console";
import type { GameServer } from "@/modules/game-servers/domain/game-server.entity";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { WorldArchives } from "@/modules/game-servers/domain/world-archives";
import type { BackupRetention } from "./backup-retention";

export interface BackupJob {
  serverId: string;
  /** The record made when it was asked for. Its schedule makes none. */
  backupId?: string;
  trigger: BackupTrigger;
  userId?: string | null;
}

/**
 * Archives the world. A game that is running is first told to write it down
 * and hold still; a console that does not answer does not stop the backup.
 */
export class RunBackupHandler {
  constructor(
    private readonly servers: GameServerRepository,
    private readonly backups: GameBackupRepository,
    private readonly runtime: GameServerRuntime,
    private readonly console: GameConsole,
    private readonly archives: WorldArchives,
    private readonly retention: BackupRetention,
    private readonly news: BackupNews,
  ) {}

  async execute(job: BackupJob): Promise<void> {
    const server = await this.servers.findById(job.serverId);
    if (!server) return; // Deleted since.

    const backup = beginBackup(await this.recordOf(job));
    await this.backups.save(backup);
    const { preCommands, postCommands, settleSeconds } = server.game.backup;
    const listens = server.hasConsole && (await this.runtime.isRunning(server));

    try {
      if (listens && preCommands.length > 0) {
        await this.tell(server, preCommands);
        await new Promise((resolve) => setTimeout(resolve, settleSeconds * 1000));
      }
      const sizeBytes = await this.archives.create(server, backup.filename);
      await this.backups.save(completeBackup(backup, sizeBytes));
      await this.retention.apply(server.id);
      this.news.completed(server, sizeBytes);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.backups.save(failBackup(backup, message));
      this.news.failed(server, message);
      throw err;
    } finally {
      // Even after a failure, or the game would never write its world again.
      if (listens) await this.tell(server, postCommands);
    }
  }

  private async recordOf({ serverId, backupId, trigger, userId }: BackupJob): Promise<GameBackup> {
    const asked = backupId ? await this.backups.find(serverId, backupId) : null;
    return asked ?? createBackup(serverId, trigger, userId ?? null);
  }

  private async tell(server: GameServer, commands: string[]): Promise<void> {
    for (const command of commands) await this.console.send(server, command).catch(() => {});
  }
}
