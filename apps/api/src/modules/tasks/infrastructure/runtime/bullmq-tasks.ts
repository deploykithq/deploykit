import { taskQueue } from "../../../../lib/redis";
import { removeTaskSchedule, upsertTaskSchedule } from "../../../../lib/task-scheduler";

import type { RunQueue } from "../../domain/run-queue";
import type { TaskSchedule } from "../../domain/task-schedule";

export const bullmqTaskSchedule: TaskSchedule = {
  apply: (task) => upsertTaskSchedule(task.toState()),
  remove: (taskId) => removeTaskSchedule(taskId),
};

export const bullmqRunQueue: RunQueue = {
  async enqueue(runId) {
    await taskQueue.add("task", { runId });
  },
};
