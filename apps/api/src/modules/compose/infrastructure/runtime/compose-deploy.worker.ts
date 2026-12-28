import { Worker } from "bullmq";

import { redis } from "@/shared/infrastructure/redis/redis";

import type { RunDeploymentHandler } from "@/modules/compose/application/jobs/run-deployment.handler";
import type { DeployMode } from "@/modules/compose/domain/stack-deployments";

/** What `bullmq-stack-deployments.ts` puts in the queue. */
interface DeployJobDataI {
  deploymentId: string;
  composeServiceId: string;
  mode: DeployMode;
}

export const startWorker = (deployment: RunDeploymentHandler): void => {
  const worker = new Worker<DeployJobDataI>(
    "compose-deploy",
    ({ data }) => deployment.execute(data.composeServiceId, data.deploymentId, data.mode),
    {
      connection: redis,
      concurrency: 2,
      // Long enough for a busy process not to lose its job. One that is lost
      // fails: run again, it could meet its first run still going on.
      lockDuration: 120_000,
      stalledInterval: 60_000,
      maxStalledCount: 0,
      removeOnComplete: { count: 50 },
      removeOnFail: { count: 20 },
    },
  );
  worker.on("completed", (job) => console.log(`[compose-deploy-worker] Job ${job.id} completed`));
  worker.on("failed", (job, err) => {
    console.error(`[compose-deploy-worker] Job ${job?.id} failed:`, err.message);
  });
  console.log("[compose-deploy-worker] Worker started, waiting for jobs...");
};
