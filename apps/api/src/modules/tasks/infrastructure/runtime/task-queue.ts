import { and, eq, isNotNull } from "drizzle-orm";

import { db } from "../../../../db/index";
import { scheduledTasks } from "../../../../db/schema/index";
import { CronSchedules } from "../../../../shared/infrastructure/queue/cron-schedules";
import { createQueue } from "../../../../shared/infrastructure/queue/job-queue";

import type { ScheduledTaskT } from "../../../../db/schema/index";

/**
 * Its own queue: a `migrate` must never wait behind an image build. Nothing is
 * tried again: it may have done half its work.
 */
export const taskQueue = createQueue("task", { keep: { completed: 100, failed: 50 } });

const schedules = new CronSchedules(taskQueue, {
  prefix: "task",
  jobName: "task",
  dataOf: (taskId) => ({ taskId }),
  owner: "Task",
  what: "cron",
});

type TaskCron = Pick<ScheduledTaskT, "id" | "cron" | "timezone" | "enabled">;

/** A task without a cron, or one that is off, only runs when somebody asks. */
export const scheduleTask = ({ id, cron, timezone, enabled }: TaskCron): Promise<void> =>
  schedules.set(id, cron && enabled ? { pattern: cron, timezone } : null);

export const unscheduleTask = (taskId: string): Promise<void> => schedules.remove(taskId);

export const restoreTaskSchedules = async (): Promise<void> => {
  const tasks = await db.query.scheduledTasks.findMany({
    where: and(eq(scheduledTasks.enabled, true), isNotNull(scheduledTasks.cron)),
  });
  await schedules.restore(
    tasks.map(({ id, cron, timezone }) => ({ id, pattern: cron!, timezone })),
  );
};
