import type { GameFiles } from "@/modules/game-servers/domain/game-files";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { RenamePathCommand } from "./rename-path.command";

export class RenamePathHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly files: GameFiles,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId, volume, path, to }: RenamePathCommand): Promise<void> {
    const server = await this.finder.findOperable(actor, serverId);
    await this.files.rename(server, volume, path, to);
    await this.audit.record(actor, server, "game_server.file_rename", { volume, from: path, to });
  }
}
