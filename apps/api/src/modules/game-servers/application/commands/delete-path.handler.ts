import type { GameFiles } from "@/modules/game-servers/domain/game-files";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { DeletePathCommand } from "./delete-path.command";

export class DeletePathHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly files: GameFiles,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId, volume, path }: DeletePathCommand): Promise<void> {
    const server = await this.finder.findOperable(actor, serverId);
    await this.files.delete(server, volume, path);
    await this.audit.record(actor, server, "game_server.file_delete", { volume, path });
  }
}
