import type { CommandRunner } from "@/modules/tasks/domain/command-runner";
import type { RunQueue } from "@/modules/tasks/domain/run-queue";
import type { TaskRun } from "@/modules/tasks/domain/task-run.entity";
import type { TaskRunRepository } from "@/modules/tasks/domain/task-run.repository";
import type { TaskRepository } from "@/modules/tasks/domain/task.repository";

/**
 * For the worker, before it takes any job: ends the runs that were going on
 * when DeployKit last stopped. Left as `running`, they would make every later
 * run of their task be skipped.
 *
 * A command is not run again: it may have done half its work.
 */
export class RecoverInterruptedRunsHandler {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly runs: TaskRunRepository,
    private readonly queue: RunQueue,
    private readonly runner: CommandRunner,
  ) {}

  async execute(): Promise<void> {
    const unfinished = await this.runs.listUnfinished();
    if (unfinished.length === 0) return;
    const waiting = new Set(await this.queue.waiting());
    const interrupted = unfinished.filter((run) => !waiting.has(run.id));
    await Promise.all(interrupted.map((run) => this.end(run)));
  }

  private async end(run: TaskRun): Promise<void> {
    // Or it would go on next to the task's following run.
    await this.runner.abandon(run);
    run.interrupt();
    await this.runs.save(run);
    if (run.taskId) await this.tasks.recordOutcome(run.taskId, run.status);
  }
}
