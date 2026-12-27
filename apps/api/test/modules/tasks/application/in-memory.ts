import { DomainError } from "../../../../src/shared/domain/errors";
import { Task } from "../../../../src/modules/tasks/domain/task.entity";
import { TaskRun } from "../../../../src/modules/tasks/domain/task-run.entity";

import type { CommandRunner } from "../../../../src/modules/tasks/domain/command-runner";
import type { CronCalendar } from "../../../../src/modules/tasks/domain/cron-calendar";
import type { RunEvents } from "../../../../src/modules/tasks/domain/run-events";
import type { RunOutputs } from "../../../../src/modules/tasks/domain/run-output";
import type { TaskRepository } from "../../../../src/modules/tasks/domain/task.repository";
import type { TaskState } from "../../../../src/modules/tasks/domain/task.entity";
import type { TaskRunRepository } from "../../../../src/modules/tasks/domain/task-run.repository";
import type { CommandResult, TaskRunState } from "../../../../src/modules/tasks/domain/task-run.entity";

/** The module's ports without a database, Docker or Redis, for unit tests. */

export class InMemoryTaskRepository implements TaskRepository {
  readonly rows = new Map<string, TaskState>();

  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? new Task(row) : null;
  }

  async listOf() {
    return [...this.rows.values()].map((row) => new Task(row));
  }

  async save(task: Task) {
    this.rows.set(task.id, task.toState());
  }

  async delete(id: string) {
    this.rows.delete(id);
  }

  async recordOutcome(taskId: string, lastStatus: string) {
    this.rows.set(taskId, { ...this.rows.get(taskId)!, lastStatus });
  }
}

export class InMemoryTaskRunRepository implements TaskRunRepository {
  readonly rows = new Map<string, TaskRunState>();

  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? new TaskRun(row) : null;
  }

  async save(run: TaskRun) {
    this.rows.set(run.id, run.toState());
  }

  /** In the order they were stored. */
  async mustWait(run: TaskRun) {
    const rows = [...this.rows.values()];
    return rows
      .slice(
        0,
        rows.findIndex((row) => row.id === run.id),
      )
      .some((row) => row.taskId === run.taskId && row.status === "running");
  }

  async listUnfinished() {
    return [...this.rows.values()]
      .filter((row) => row.status === "running")
      .map((row) => new TaskRun(row));
  }

  async prune() {}
}

/** Prints `prints`, then gives `result` or fails with it. */
export class ScriptedRunner implements CommandRunner {
  readonly ran: string[] = [];
  prints: string[] = [];
  result: CommandResult | Error = { exitCode: 0, containerId: "c", timedOut: false };

  async run(run: TaskRun, print: (text: string) => void) {
    this.ran.push(run.toState().command);
    this.prints.forEach(print);
    if (this.result instanceof Error) throw this.result;
    return this.result;
  }

  readonly abandoned: string[] = [];

  async abandon(run: TaskRun) {
    this.abandoned.push(run.id);
  }
}

export const plainOutputs: RunOutputs = {
  open() {
    let output = "";
    return {
      print: (text) => void (output += text),
      close: () => ({ output, outputTruncated: false }),
    };
  },
};

export class RecordingEvents implements RunEvents {
  readonly told: string[] = [];

  finished(run: TaskRun) {
    this.told.push(`finished ${run.status}`);
  }

  async failed(run: TaskRun) {
    this.told.push(`failed ${run.status}`);
  }
}

/** Only knows "daily". */
export const simpleCalendar: CronCalendar = {
  assertValid(cron) {
    if (cron !== "daily") throw new DomainError("BAD_REQUEST", `Bad cron ${cron}`);
  },
  next(cron) {
    this.assertValid(cron, "UTC");
    return [new Date(0)];
  },
};
