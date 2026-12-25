import type { GameFiles } from "../../domain/game-files";
import type { GameServerFinder } from "../game-server-finder";
import type { ReadFileQuery } from "./read-file.query";

export class ReadFileHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly files: GameFiles,
  ) {}

  async execute({
    actor,
    serverId,
    volume,
    path,
  }: ReadFileQuery): Promise<{ content: string; size: number }> {
    const { server } = await this.finder.find(actor, serverId, "secrets");
    return this.files.read(server, volume, path);
  }
}
