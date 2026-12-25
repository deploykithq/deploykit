import { gameBackupQueue } from "../../../../lib/redis";

import type { GameServerJobs } from "../../domain/game-server-jobs";

/** One queue with concurrency 1, consumed by `workers/game-backup.worker.ts`. */
export const bullmqGameServerJobs: GameServerJobs = {
  async backup({ id, gameServerId, trigger, triggeredBy }) {
    const data = { gameServerId, backupId: id, trigger, userId: triggeredBy };
    await gameBackupQueue.add("backup", data);
  },
  async restore({ id, gameServerId }) {
    await gameBackupQueue.add("restore", { gameServerId, backupId: id });
  },
  async applyMods(gameServerId, safety) {
    await gameBackupQueue.add("apply-mods", { gameServerId, backupId: safety?.id });
  },
  async updateImage(gameServerId, safety) {
    await gameBackupQueue.add("update-image", { gameServerId, backupId: safety?.id });
  },
  async regenerateWorld(gameServerId, safety, values) {
    await gameBackupQueue.add("regenerate-world", { gameServerId, backupId: safety.id, values });
  },
};
