import type { GameBackup } from "@/modules/game-servers/domain/game-backup";
import type { GameBackupRepository } from "@/modules/game-servers/domain/game-backup.repository";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { ListBackupsQuery } from "./list-backups.query";

export class ListBackupsHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly backups: GameBackupRepository,
  ) {}

  async execute({ actor, serverId }: ListBackupsQuery): Promise<GameBackup[]> {
    const { server } = await this.finder.find(actor, serverId, "view");
    return this.backups.listOf(server.id);
  }
}
