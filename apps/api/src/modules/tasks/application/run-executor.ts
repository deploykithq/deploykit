import { RUNS_KEPT } from "@/modules/tasks/domain/task-run.entity";

import type { CommandRunner } from "@/modules/tasks/domain/command-runner";
import type { RunEvents } from "@/modules/tasks/domain/run-events";
import type { RunOutput, RunOutputs } from "@/modules/tasks/domain/run-output";
import type { CommandResult, TaskRun } from "@/modules/tasks/domain/task-run.entity";
import type { TaskRunRepository } from "@/modules/tasks/domain/task-run.repository";
import type { TaskRepository } from "@/modules/tasks/domain/task.repository";

/** Runs a stored run to its end and records how it went. */
export class RunExecutor {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly runs: TaskRunRepository,
    private readonly runner: CommandRunner,
    private readonly outputs: RunOutputs,
    private readonly events: RunEvents,
  ) {}

  async execute(run: TaskRun): Promise<void> {
    const startedAt = Date.now();
    const output = this.outputs.open(run.id);
    const result = await this.runCommand(run, output);
    run.finish(result, output.close(), Date.now() - startedAt);

    await this.runs.save(run);
    if (run.taskId) await this.tasks.recordOutcome(run.taskId, run.status);
    this.events.finished(run);
    await this.runs.prune(run, RUNS_KEPT);
    if (!run.succeeded) await this.events.failed(run);
  }

  /** Its output is where the user looks, so that is where problems are told. */
  private async runCommand(run: TaskRun, output: RunOutput): Promise<CommandResult> {
    try {
      const result = await this.runner.run(run, (text) => output.print(text));
      if (result.timedOut) output.print("\n[deploykit] Command timed out and was killed.\n");
      return result;
    } catch (err) {
      output.print(`\n[deploykit] ${err instanceof Error ? err.message : err}\n`);
      return { exitCode: null, containerId: null, timedOut: false };
    }
  }
}
