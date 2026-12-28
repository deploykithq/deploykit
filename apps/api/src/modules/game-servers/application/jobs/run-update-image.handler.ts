import { refusalAfter } from "@/modules/game-servers/domain/safety-backup";

import type { GameBackupRepository } from "@/modules/game-servers/domain/game-backup.repository";
import type { GameImages } from "@/modules/game-servers/domain/game-images";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { JobReporter } from "./job-reporter";

/**
 * Moves the server to the image its game uses now. It is pulled before the
 * server is stopped, so that nothing changes if the registry is down.
 */
export class RunUpdateImageHandler {
  constructor(
    private readonly servers: GameServerRepository,
    private readonly backups: GameBackupRepository,
    private readonly images: GameImages,
    private readonly runtime: GameServerRuntime,
    private readonly reporter: JobReporter,
  ) {}

  async execute(serverId: string, backupId?: string): Promise<void> {
    const server = await this.servers.findById(serverId);
    if (!server) return; // Deleted since.

    const backup = backupId ? await this.backups.find(serverId, backupId) : null;
    const refusal = backup && refusalAfter(backup, "the image was not updated");
    if (refusal) await this.reporter.refuse(server, refusal);

    const before = server.copy();
    // Asked again: the game may have moved on while this waited.
    const image = await this.images.latestOf(server);
    if (image) server.followImage(image);
    try {
      await this.images.pull(server);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      await this.reporter.refuse(before, `Could not pull the new image: ${reason}`);
    }

    await this.reporter.attempt(server, "Updating the image", async () => {
      if (image) await this.servers.save(server);
      if (server.isBuilt) await this.runtime.rebuild(before, server);
      else await this.runtime.setStatus(server, "idle");
    });
  }
}
