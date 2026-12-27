import type { TaskRun } from "./task-run.entity";

/** Port: where runs are kept. */
export interface TaskRunRepository {
  findById(id: string): Promise<TaskRun | null>;
  /** Does nothing for a run whose service was deleted while it ran. */
  save(run: TaskRun): Promise<void>;
  /**
   * Whether an earlier run of its task is still going on. Only an earlier one:
   * of two started together, each would otherwise wait for the other. The run
   * has to be stored.
   */
  mustWait(run: TaskRun): Promise<boolean>;
  /** Those left as `running`, whether or not anything still runs them. */
  listUnfinished(): Promise<TaskRun[]>;
  /**
   * Deletes all but the newest `keep` runs of the same task or, without one,
   * of the same service's own commands.
   */
  prune(run: TaskRun, keep: number): Promise<void>;
}
