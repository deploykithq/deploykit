import { DomainError } from "@/shared/domain/errors";

import type { GameConsole } from "@/modules/game-servers/domain/game-console";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { RateLimiter } from "@/modules/game-servers/application/rate-limiter";
import type { SendConsoleCommandCommand } from "./send-console-command.command";

export class SendConsoleCommandHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly limiter: RateLimiter,
    private readonly console: GameConsole,
    private readonly audit: GameServerAudit,
  ) {}

  /** Returns the reply, or null if it can only be seen in the logs. */
  async execute({ actor, serverId, line }: SendConsoleCommandCommand): Promise<string | null> {
    const server = await this.finder.findOperable(actor, serverId);
    const key = `game-console:${actor.user.id}:${server.id}`;
    if (await this.limiter.isLimited(key, 20, 10_000)) {
      throw new DomainError("TOO_MANY_REQUESTS", "Too many commands. Slow down.");
    }
    const reply = await this.console.send(server, line);
    await this.audit.record(actor, server, "game_server.console_command", {
      command: line.slice(0, 200),
    });
    return reply;
  }
}
