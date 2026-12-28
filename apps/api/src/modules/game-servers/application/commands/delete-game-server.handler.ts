import type { BackupSchedule } from "@/modules/game-servers/domain/backup-schedule";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { DeleteGameServerCommand } from "./delete-game-server.command";

export class DeleteGameServerHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly servers: GameServerRepository,
    private readonly schedule: BackupSchedule,
    private readonly runtime: GameServerRuntime,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId, deleteData }: DeleteGameServerCommand): Promise<void> {
    const { server } = await this.finder.find(actor, serverId, "admin");
    server.assertWorldInPlace();
    await this.schedule.remove(server.id);
    await this.runtime.remove(server, deleteData);
    await this.servers.delete(server.id);
    await this.audit.record(actor, server, "game_server.delete", {
      gameId: server.game.id,
      deleteData,
    });
  }
}
