import type { TaskRunRepository } from "@/modules/tasks/domain/task-run.repository";
import type { RunExecutor } from "@/modules/tasks/application/run-executor";

/** For the worker: a run someone asked for, stored when they did. */
export class ExecuteQueuedRunHandler {
  constructor(
    private readonly runs: TaskRunRepository,
    private readonly executor: RunExecutor,
  ) {}

  async execute(runId: string): Promise<void> {
    const run = await this.runs.findById(runId);
    if (!run) return; // Its service was deleted since.

    if (await this.runs.mustWait(run)) {
      run.skip();
      await this.runs.save(run);
      return;
    }
    await this.executor.execute(run);
  }
}
