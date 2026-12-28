import { ownerOf } from "./task-target";

import type { Task } from "./task.entity";
import type { TaskOwner, TaskTarget } from "./task-target";

export interface TaskRunState extends TaskOwner {
  id: string;
  /** Null for a command without a task, and once its task is deleted. */
  taskId: string | null;
  taskName: string | null;
  command: string;
  timeoutSeconds: number;
  /** running | success | failed | timed_out | skipped */
  status: string;
  exitCode: number | null;
  /** The end of what it printed. */
  output: string | null;
  outputTruncated: boolean;
  /** schedule | manual */
  trigger: string;
  triggeredBy: string | null;
  containerId: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  durationMs: number | null;
}

export interface CommandResult {
  /** Null if it never started. */
  exitCode: number | null;
  containerId: string | null;
  timedOut: boolean;
}

export interface PrintedOutput {
  output: string;
  outputTruncated: boolean;
}

/** Older runs of the same task, or of a service's own commands, are deleted. */
export const RUNS_KEPT = 50;

const NOT_STARTED = {
  status: "running",
  exitCode: null,
  output: null,
  outputTruncated: false,
  containerId: null,
  finishedAt: null,
  durationMs: null,
};

/**
 * One execution. It copies the name, command and timeout, so that editing or
 * deleting the task changes neither a run under way nor the history.
 */
export class TaskRun {
  constructor(private state: TaskRunState) {}

  /** Without a user, its schedule asked for it. */
  static ofTask(task: Task, triggeredBy: string | null): TaskRun {
    const { id, name, command, timeoutSeconds } = task.toState();
    return new TaskRun({
      ...NOT_STARTED,
      ...ownerOf(task.target),
      id: crypto.randomUUID(),
      taskId: id,
      taskName: name,
      command,
      timeoutSeconds,
      trigger: triggeredBy ? "manual" : "schedule",
      triggeredBy,
      startedAt: new Date(),
    });
  }

  static ofCommand(
    target: TaskTarget,
    command: string,
    timeoutSeconds: number,
    triggeredBy: string,
  ): TaskRun {
    return new TaskRun({
      ...NOT_STARTED,
      ...ownerOf(target),
      id: crypto.randomUUID(),
      taskId: null,
      taskName: null,
      command,
      timeoutSeconds,
      trigger: "manual",
      triggeredBy,
      startedAt: new Date(),
    });
  }

  get id(): string {
    return this.state.id;
  }

  get taskId(): string | null {
    return this.state.taskId;
  }

  get status(): string {
    return this.state.status;
  }

  get succeeded(): boolean {
    return this.state.status === "success";
  }

  /** It never ran, because another run of its task was still going on. */
  skip(): void {
    this.state = { ...this.state, status: "skipped", finishedAt: new Date(), durationMs: 0 };
  }

  /** DeployKit stopped while it ran, so nobody knows how it ended. */
  interrupt(): void {
    const { output, startedAt } = this.state;
    const finishedAt = new Date();
    this.state = {
      ...this.state,
      status: "failed",
      output: `${output ?? ""}\n[deploykit] Interrupted: DeployKit restarted while this was running.\n`,
      finishedAt,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
    };
  }

  finish(result: CommandResult, printed: PrintedOutput, durationMs: number): void {
    const { exitCode, containerId, timedOut } = result;
    this.state = {
      ...this.state,
      ...printed,
      exitCode,
      containerId,
      status: timedOut ? "timed_out" : exitCode === 0 ? "success" : "failed",
      finishedAt: new Date(),
      durationMs,
    };
  }

  toState(): TaskRunState {
    return { ...this.state };
  }
}
