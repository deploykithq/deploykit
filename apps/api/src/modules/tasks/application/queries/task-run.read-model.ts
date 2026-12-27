import type { TaskOwner, TaskTarget } from "@/modules/tasks/domain/task-target";

/** What `GetRunOutputHandler` has to know of a run. */
export interface RunOutputDetail extends TaskOwner {
  id: string;
  status: string;
  exitCode: number | null;
  output: string | null;
  outputTruncated: boolean;
  durationMs: number | null;
}

/** Port: runs as clients see them. Summaries leave out the output. */
export interface TaskRunReadModel<TSummary> {
  /** Newest first. */
  listOf(target: TaskTarget, limit: number, taskId?: string): Promise<TSummary[]>;
  findOutput(runId: string): Promise<RunOutputDetail | null>;
}
