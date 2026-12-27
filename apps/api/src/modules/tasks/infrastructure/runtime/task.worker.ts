import { Worker } from "bullmq";

import { redis } from "../../../../lib/redis";

import type { ExecuteQueuedRunHandler } from "../../application/commands/execute-queued-run.handler";
import type { ExecuteScheduledTaskHandler } from "../../application/commands/execute-scheduled-task.handler";

/** Two kinds of job: `taskId` from a schedule, `runId` from a user. */
interface TaskJobDataI {
  taskId?: string;
  runId?: string;
}

/** Commands may be long: one must not hold up every other service's schedule. */
const CONCURRENCY = 3;

export const createTaskWorker = (
  scheduled: ExecuteScheduledTaskHandler,
  queued: ExecuteQueuedRunHandler,
): Worker<TaskJobDataI> => {
  const worker = new Worker<TaskJobDataI>(
    "task",
    async ({ data: { taskId, runId } }) => {
      if (runId) await queued.execute(runId);
      else if (taskId) await scheduled.execute(taskId);
    },
    { connection: redis, concurrency: CONCURRENCY },
  );
  worker.on("failed", (job, err) => {
    console.error(`[task-worker] Job ${job?.id} failed:`, err.message);
  });
  console.log("[task-worker] Worker started");
  return worker;
};
