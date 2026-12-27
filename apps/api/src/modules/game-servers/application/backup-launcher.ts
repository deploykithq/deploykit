import { createBackup } from "@/modules/game-servers/domain/game-backup";

import type { Actor } from "@/shared/application/actor";
import type { BackupTrigger, GameBackup } from "@/modules/game-servers/domain/game-backup";
import type { GameBackupRepository } from "@/modules/game-servers/domain/game-backup.repository";
import type { GameServer } from "@/modules/game-servers/domain/game-server.entity";
import type { GameServerJobs } from "@/modules/game-servers/domain/game-server-jobs";

export class BackupLauncher {
  constructor(
    private readonly backups: GameBackupRepository,
    private readonly jobs: GameServerJobs,
  ) {}

  /** The record comes first, so that the backup shows up while it waits. */
  async launch(actor: Actor, server: GameServer, trigger: BackupTrigger): Promise<GameBackup> {
    const backup = createBackup(server.id, trigger, actor.user.id);
    await this.backups.save(backup);
    await this.jobs.backup(backup);
    return backup;
  }
}
