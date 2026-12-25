import type { GameFiles } from "../../domain/game-files";
import type { GameServerAudit } from "../game-server-audit";
import type { GameServerFinder } from "../game-server-finder";
import type { MakeDirectoryCommand } from "./make-directory.command";

export class MakeDirectoryHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly files: GameFiles,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId, volume, path, name }: MakeDirectoryCommand): Promise<void> {
    const server = await this.finder.findOperable(actor, serverId);
    const made = await this.files.makeDirectory(server, volume, path, name);
    await this.audit.record(actor, server, "game_server.file_mkdir", { volume, path: made });
  }
}
