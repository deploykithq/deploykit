import type { GameBackup } from "../../domain/game-backup";
import type { BackupLauncher } from "../backup-launcher";
import type { GameServerAudit } from "../game-server-audit";
import type { GameServerFinder } from "../game-server-finder";
import type { CreateBackupCommand } from "./create-backup.command";

export class CreateBackupHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly backups: BackupLauncher,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId }: CreateBackupCommand): Promise<GameBackup> {
    const server = await this.finder.findOperable(actor, serverId);
    const backup = await this.backups.launch(actor, server, "manual");
    await this.audit.record(actor, server, "game_server.backup");
    return backup;
  }
}
