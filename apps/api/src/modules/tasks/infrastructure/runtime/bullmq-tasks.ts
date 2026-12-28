import { scheduleTask, taskQueue, unscheduleTask } from "./task-queue";

import type { RunQueue } from "@/modules/tasks/domain/run-queue";
import type { TaskSchedule } from "@/modules/tasks/domain/task-schedule";

export const bullmqTaskSchedule: TaskSchedule = {
  apply: (task) => scheduleTask(task.toState()),
  remove: (taskId) => unscheduleTask(taskId),
};

export const bullmqRunQueue: RunQueue = {
  async enqueue(runId) {
    await taskQueue.add("task", { runId });
  },
  async waiting() {
    const jobs = await taskQueue.getJobs(["waiting", "delayed", "paused", "prioritized"]);
    return jobs.flatMap((job) => (job?.data.runId ? [job.data.runId as string] : []));
  },
};
