import type { FileEntry, GameFiles } from "../../domain/game-files";
import type { GameServerFinder } from "../game-server-finder";
import type { ListFilesQuery } from "./list-files.query";

export class ListFilesHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly files: GameFiles,
  ) {}

  async execute({
    actor,
    serverId,
    volume,
    path,
  }: ListFilesQuery): Promise<{ entries: FileEntry[]; truncated: boolean }> {
    const { server } = await this.finder.find(actor, serverId, "secrets");
    return this.files.list(server, volume, path);
  }
}
