import { gameBackupQueue } from "./game-backup-queue";

import type { GameServerJobs } from "@/modules/game-servers/domain/game-server-jobs";

/** Consumed by `game-backup.worker.ts`, one at a time. */
export const bullmqGameServerJobs: GameServerJobs = {
  async backup({ id, gameServerId, trigger, triggeredBy }) {
    const data = { gameServerId, backupId: id, trigger, userId: triggeredBy };
    await gameBackupQueue.add("backup", data);
  },
  async restore({ id, gameServerId }, safety) {
    const data = { gameServerId, backupId: id, safetyBackupId: safety?.id };
    await gameBackupQueue.add("restore", data);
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
  async serversReplacingWorld() {
    const jobs = await gameBackupQueue.getJobs(["active", "waiting", "delayed", "paused"]);
    return jobs
      .filter((job) => job && ["restore", "regenerate-world"].includes(job.name))
      .map((job) => job.data.gameServerId as string);
  },
};
