import type { TaskRun } from "./task-run.entity";

/** Port: tells people how a run went. */
export interface RunEvents {
  /** To whoever is watching it. */
  finished(run: TaskRun): void;
  /** To the project's notification channels. Never fails. */
  failed(run: TaskRun): Promise<void>;
}
