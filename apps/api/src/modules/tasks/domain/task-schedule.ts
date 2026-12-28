import type { Task } from "./task.entity";

/** Port: what starts tasks at their time. */
export interface TaskSchedule {
  /** Takes effect now. Without a cron, or disabled, a task has no schedule. */
  apply(task: Task): Promise<void>;
  remove(taskId: string): Promise<void>;
}
