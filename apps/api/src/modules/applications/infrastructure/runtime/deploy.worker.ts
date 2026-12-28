import { Worker } from "bullmq";

import { redis } from "@/shared/infrastructure/redis/redis";

import type {
  DeploymentJob,
  RunDeploymentHandler,
} from "@/modules/applications/application/jobs/run-deployment.handler";

export const startWorker = (deployment: RunDeploymentHandler): void => {
  const worker = new Worker<DeploymentJob>("deploy", ({ data }) => deployment.execute(data), {
    connection: redis,
    concurrency: 2,
    // Long enough for a busy process not to lose its job. One that is lost
    // fails: run again, it could meet its first run still going on, and leave
    // two builds mixed in the same log.
    lockDuration: 120_000,
    stalledInterval: 60_000,
    maxStalledCount: 0,
    removeOnComplete: { count: 50 },
    removeOnFail: { count: 20 },
  });
  worker.on("completed", (job) => console.log(`[deploy-worker] Job ${job.id} completed`));
  worker.on("failed", (job, err) => {
    console.error(`[deploy-worker] Job ${job?.id} failed:`, err.message);
  });
  worker.on("stalled", (jobId) => {
    console.warn(`[deploy-worker] Job ${jobId} lost its lock: it fails instead of running again`);
  });
  console.log("[deploy-worker] Worker started, waiting for jobs...");
};
