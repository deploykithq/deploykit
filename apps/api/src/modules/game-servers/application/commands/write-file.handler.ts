import type { GameFiles } from "@/modules/game-servers/domain/game-files";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { WriteFileCommand } from "./write-file.command";

export class WriteFileHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly files: GameFiles,
    private readonly audit: GameServerAudit,
  ) {}

  async execute(command: WriteFileCommand): Promise<{ size: number }> {
    const { actor, serverId, volume, path, content } = command;
    const server = await this.finder.findOperable(actor, serverId);
    const result = await this.files.write(server, volume, path, content);
    await this.audit.record(actor, server, "game_server.file_write", {
      volume,
      path,
      size: result.size,
    });
    return result;
  }
}
