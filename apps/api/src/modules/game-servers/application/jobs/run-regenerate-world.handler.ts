import { refusalAfter } from "@/modules/game-servers/domain/safety-backup";

import type { GameBackupRepository } from "@/modules/game-servers/domain/game-backup.repository";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { GameWorlds } from "@/modules/game-servers/domain/game-worlds";
import type { JobReporter } from "./job-reporter";

/**
 * Deletes the world and builds the server again, so that it makes another. It
 * always ends up running: left stopped, the world would be made at some later
 * start, and stopping it halfway could leave half of one.
 */
export class RunRegenerateWorldHandler {
  constructor(
    private readonly servers: GameServerRepository,
    private readonly backups: GameBackupRepository,
    private readonly worlds: GameWorlds,
    private readonly runtime: GameServerRuntime,
    private readonly reporter: JobReporter,
  ) {}

  async execute(serverId: string, backupId: string, values: Record<string, string>): Promise<void> {
    const server = await this.servers.findById(serverId);
    if (!server) return; // Deleted since.

    const backup = await this.backups.find(serverId, backupId);
    const refusal = backup
      ? refusalAfter(backup, "the world was not deleted")
      : "The safety backup is missing";
    if (refusal) await this.reporter.refuse(server, refusal);
    if (!(await this.worlds.isDeclared(server))) {
      await this.reporter.refuse(server, "This game does not declare where its world lives");
    }

    await this.reporter.attempt(server, "Regenerating the world", async () => {
      await this.runtime.halt(server);
      await this.worlds.clear(server);
      // Only now: until it is gone, the old values are the world's.
      server.configure({ config: { ...server.config, ...values } });
      await this.servers.save(server);
      await this.runtime.build(server);
    });
  }
}
