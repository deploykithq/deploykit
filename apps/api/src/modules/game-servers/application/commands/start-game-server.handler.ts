import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { StartGameServerCommand } from "./start-game-server.command";

export class StartGameServerHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly runtime: GameServerRuntime,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId }: StartGameServerCommand): Promise<{ provisioned: boolean }> {
    const server = await this.finder.findOperable(actor, serverId);
    server.assertWorldInPlace();
    const result = await this.runtime.start(server);
    await this.audit.record(actor, server, "game_server.start");
    return result;
  }
}
