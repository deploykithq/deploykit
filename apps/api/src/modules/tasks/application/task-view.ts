import type { CronCalendar } from "@/modules/tasks/domain/cron-calendar";
import type { Task, TaskState } from "@/modules/tasks/domain/task.entity";

export interface TaskView extends TaskState {
  /** Null if nothing will start it. */
  nextRunAt: Date | null;
}

const nextRunOf = ({ cron, timezone, enabled }: Task, calendar: CronCalendar): Date | null => {
  if (!cron || !enabled) return null;
  try {
    return calendar.next(cron, timezone, 1)[0] ?? null;
  } catch {
    // Stored before, by a version that took it.
    return null;
  }
};

export const viewOf = (task: Task, calendar: CronCalendar): TaskView => ({
  ...task.toState(),
  nextRunAt: nextRunOf(task, calendar),
});
