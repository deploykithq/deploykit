import { assertDeletable } from "../../domain/game-backup";

import type { BackupArchives } from "../../domain/backup-archives";
import type { GameBackupRepository } from "../../domain/game-backup.repository";
import type { GameServerAudit } from "../game-server-audit";
import type { GameServerFinder } from "../game-server-finder";
import type { DeleteBackupCommand } from "./delete-backup.command";

export class DeleteBackupHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly backups: GameBackupRepository,
    private readonly archives: BackupArchives,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId, backupId }: DeleteBackupCommand): Promise<void> {
    const server = await this.finder.findOperable(actor, serverId);
    const backup = await this.backups.find(server.id, backupId);
    assertDeletable(backup);
    await this.archives.delete(backup);
    await this.backups.delete(backup.id);
    await this.audit.record(actor, server, "game_server.delete_backup", { backupId });
  }
}
