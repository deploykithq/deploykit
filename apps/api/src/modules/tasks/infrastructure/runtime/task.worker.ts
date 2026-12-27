import { Worker } from "bullmq";

import { redis } from "@/shared/infrastructure/redis/redis";

import type { ExecuteQueuedRunHandler } from "@/modules/tasks/application/commands/execute-queued-run.handler";
import type { ExecuteScheduledTaskHandler } from "@/modules/tasks/application/commands/execute-scheduled-task.handler";
import type { RecoverInterruptedRunsHandler } from "@/modules/tasks/application/commands/recover-interrupted-runs.handler";

/** Two kinds of job: `taskId` from a schedule, `runId` from a user. */
interface TaskJobDataI {
  taskId?: string;
  runId?: string;
}

/** Commands may be long: one must not hold up every other service's schedule. */
const CONCURRENCY = 3;

export const startWorker = async (
  interrupted: RecoverInterruptedRunsHandler,
  scheduled: ExecuteScheduledTaskHandler,
  queued: ExecuteQueuedRunHandler,
): Promise<void> => {
  const worker = new Worker<TaskJobDataI>(
    "task",
    async ({ data: { taskId, runId } }) => {
      if (runId) await queued.execute(runId);
      else if (taskId) await scheduled.execute(taskId);
    },
    {
      connection: redis,
      concurrency: CONCURRENCY,
      autorun: false,
      // BullMQ would run the job of a process that died again, and with it a
      // command that may have done half its work.
      maxStalledCount: 0,
    },
  );
  worker.on("failed", (job, err) => {
    console.error(`[task-worker] Job ${job?.id} failed:`, err.message);
  });

  try {
    await interrupted.execute();
  } catch (err) {
    console.error("[task-worker] Could not end interrupted runs:", err);
  }
  worker.run().catch((err) => console.error("[task-worker] Stopped:", err));
  console.log("[task-worker] Worker started");
};
