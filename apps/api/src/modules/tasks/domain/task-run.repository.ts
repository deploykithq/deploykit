import type { TaskRun } from "./task-run.entity";

/** Port: where runs are kept. */
export interface TaskRunRepository {
  findById(id: string): Promise<TaskRun | null>;
  /** Does nothing for a run whose service was deleted while it ran. */
  save(run: TaskRun): Promise<void>;
  /** Whether a run of the task, other than `exceptId`, is still going on. */
  isRunning(taskId: string, exceptId?: string): Promise<boolean>;
  /**
   * Deletes all but the newest `keep` runs of the same task or, without one,
   * of the same service's own commands.
   */
  prune(run: TaskRun, keep: number): Promise<void>;
}
