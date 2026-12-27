import type { GameServerRuntime } from "../../domain/game-server-runtime";
import type { GameServerAudit } from "../game-server-audit";
import type { GameServerFinder } from "../game-server-finder";
import type { StopGameServerCommand } from "./stop-game-server.command";

export class StopGameServerHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly runtime: GameServerRuntime,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId }: StopGameServerCommand): Promise<void> {
    const server = await this.finder.findOperable(actor, serverId);
    server.assertWorldInPlace();
    await this.runtime.stop(server);
    await this.audit.record(actor, server, "game_server.stop");
  }
}
