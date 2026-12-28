import type { GameServerJobs } from "@/modules/game-servers/domain/game-server-jobs";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";

/**
 * A job that replaces a world reports its own failures, unless the process
 * died in it or the queue lost it. Its server would then refuse everything for
 * good, so it is left in `error`, from which it can be started or restored.
 */
export class ReleaseAbandonedHandler {
  constructor(
    private readonly servers: GameServerRepository,
    private readonly jobs: GameServerJobs,
    private readonly runtime: GameServerRuntime,
  ) {}

  async execute(): Promise<void> {
    const waiting = await this.servers.listReplacingWorld();
    if (waiting.length === 0) return;
    const pending = new Set(await this.jobs.serversReplacingWorld());
    for (const server of waiting) {
      if (pending.has(server.id)) continue;
      const what =
        server.status === "restoring" ? "Restoring the backup" : "Regenerating the world";
      await this.runtime.setStatus(
        server,
        "error",
        `${what} was interrupted; the world may be incomplete`,
      );
    }
  }
}
