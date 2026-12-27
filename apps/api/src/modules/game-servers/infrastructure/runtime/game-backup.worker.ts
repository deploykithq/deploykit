import * as fs from "fs";
import { Worker } from "bullmq";

import { redis } from "@/shared/infrastructure/redis/redis";
import { GAME_BACKUP_ROOT } from "@/modules/game-servers/infrastructure/containers/game-server";

import type { ReleaseAbandonedHandler } from "@/modules/game-servers/application/jobs/release-abandoned.handler";
import type { RunApplyModsHandler } from "@/modules/game-servers/application/jobs/run-apply-mods.handler";
import type { RunBackupHandler } from "@/modules/game-servers/application/jobs/run-backup.handler";
import type { RunRegenerateWorldHandler } from "@/modules/game-servers/application/jobs/run-regenerate-world.handler";
import type { RunRestoreHandler } from "@/modules/game-servers/application/jobs/run-restore.handler";
import type { RunUpdateImageHandler } from "@/modules/game-servers/application/jobs/run-update-image.handler";
import type { BackupTrigger } from "@/modules/game-servers/domain/game-backup";

/** What `bullmq-game-server-jobs.ts` and the schedules put in the queue. */
interface GameJobDataI {
  gameServerId: string;
  /** To make, or to restore. Of any other job, the safety backup made ahead of it. */
  backupId?: string;
  /** The one made ahead of a restore. */
  safetyBackupId?: string;
  trigger?: BackupTrigger;
  userId?: string | null;
  values?: Record<string, string>;
}

interface JobHandlersI {
  backup: RunBackupHandler;
  restore: RunRestoreHandler;
  applyMods: RunApplyModsHandler;
  updateImage: RunUpdateImageHandler;
  regenerateWorld: RunRegenerateWorldHandler;
  releaseAbandoned: ReleaseAbandonedHandler;
}

/**
 * One job at a time, whatever it is: that is what makes a safety backup end
 * before the job it was made for, and keeps two from sharing a volume.
 */
export const startWorker = (handlers: JobHandlersI): void => {
  fs.mkdirSync(GAME_BACKUP_ROOT, { recursive: true });

  const release = () =>
    void handlers.releaseAbandoned.execute().catch((err: Error) => {
      console.error(`[game-backup] Could not check for interrupted jobs: ${err.message}`);
    });

  const worker = new Worker<GameJobDataI>(
    "game-backup",
    async ({ name, data }) => {
      const { gameServerId: serverId, backupId, trigger = "manual", userId, values = {} } = data;
      switch (name) {
        case "restore":
          return handlers.restore.execute(serverId, backupId!, data.safetyBackupId);
        case "apply-mods":
          return handlers.applyMods.execute(serverId, backupId);
        case "update-image":
          return handlers.updateImage.execute(serverId, backupId);
        case "regenerate-world":
          return handlers.regenerateWorld.execute(serverId, backupId!, values);
        default:
          return handlers.backup.execute({ serverId, backupId, trigger, userId });
      }
    },
    { connection: redis, concurrency: 1 },
  );
  worker.on("failed", (job, err) => {
    console.error(`[game-backup] ${job?.name} ${job?.id} failed: ${err.message}`);
    release();
  });
  release();
};
