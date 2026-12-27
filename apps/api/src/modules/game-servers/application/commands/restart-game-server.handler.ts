import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { RestartGameServerCommand } from "./restart-game-server.command";

export class RestartGameServerHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly runtime: GameServerRuntime,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId }: RestartGameServerCommand): Promise<void> {
    const server = await this.finder.findOperable(actor, serverId);
    server.assertWorldInPlace();
    await this.runtime.restart(server);
    await this.audit.record(actor, server, "game_server.restart");
  }
}
