import type { GameServer } from "@/modules/game-servers/domain/game-server.entity";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Nobody waits for a job, so what goes wrong is left next to the server's status. */
export class JobReporter {
  constructor(private readonly runtime: GameServerRuntime) {}

  /** For a job that stopped before changing anything: the server is as it was. */
  async refuse(server: GameServer, reason: string): Promise<never> {
    const status = (await this.runtime.isRunning(server)) ? "running" : "stopped";
    await this.runtime.setStatus(server, status, reason);
    throw new Error(reason);
  }

  /** For the part that does change it. */
  async attempt(server: GameServer, what: string, change: () => Promise<void>): Promise<void> {
    try {
      await change();
    } catch (err) {
      await this.runtime.setStatus(server, "error", `${what} failed: ${messageOf(err)}`);
      throw err;
    }
  }
}
