import { Worker } from "bullmq";

import { redis } from "@/shared/infrastructure/redis/redis";

import type { RunBackupHandler } from "@/modules/databases/application/jobs/run-backup.handler";

/** The queue tries a failed backup again: see `backup-queue.ts`. */
export const startWorker = (backup: RunBackupHandler): void => {
  const worker = new Worker<{ databaseId: string }>(
    "backup",
    ({ data }) => backup.execute(data.databaseId),
    { connection: redis, concurrency: 1 },
  );
  worker.on("completed", (job) => console.log(`[backup-worker] Job ${job.id} completed`));
  worker.on("failed", (job, err) => {
    console.error(`[backup-worker] Job ${job?.id} failed:`, err.message);
  });
  console.log("[backup-worker] Worker started");
};
