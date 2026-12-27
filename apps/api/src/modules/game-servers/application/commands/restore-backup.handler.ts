import { assertRestorable } from "../../domain/game-backup";

import type { GameBackupRepository } from "../../domain/game-backup.repository";
import type { GameServerJobs } from "../../domain/game-server-jobs";
import type { GameServerRuntime } from "../../domain/game-server-runtime";
import type { BackupLauncher } from "../backup-launcher";
import type { GameServerAudit } from "../game-server-audit";
import type { GameServerFinder } from "../game-server-finder";
import type { RestoreBackupCommand } from "./restore-backup.command";

export class RestoreBackupHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly backups: GameBackupRepository,
    private readonly runtime: GameServerRuntime,
    private readonly launcher: BackupLauncher,
    private readonly jobs: GameServerJobs,
    private readonly audit: GameServerAudit,
  ) {}

  async execute(command: RestoreBackupCommand): Promise<void> {
    const { actor, serverId, backupId, safetyBackup } = command;
    const server = await this.finder.findOperable(actor, serverId);
    const backup = await this.backups.find(server.id, backupId);
    assertRestorable(backup);
    server.assertCanRestore();

    const safety = safetyBackup
      ? await this.launcher.launch(actor, server, "pre-restore")
      : undefined;
    // Now, not when the job starts: another restore must not join the queue.
    await this.runtime.setStatus(server, "restoring");
    await this.jobs.restore(backup, safety);
    await this.audit.record(actor, server, "game_server.restore", { backupId, safetyBackup });
  }
}
