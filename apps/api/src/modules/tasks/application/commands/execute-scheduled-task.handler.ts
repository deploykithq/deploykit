import { TaskRun } from "@/modules/tasks/domain/task-run.entity";

import type { TaskRunRepository } from "@/modules/tasks/domain/task-run.repository";
import type { TaskRepository } from "@/modules/tasks/domain/task.repository";
import type { RunExecutor } from "@/modules/tasks/application/run-executor";

/**
 * For the worker: a task whose time has come. It is skipped while its previous
 * run goes on, so that one every minute cannot pile up.
 */
export class ExecuteScheduledTaskHandler {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly runs: TaskRunRepository,
    private readonly executor: RunExecutor,
  ) {}

  async execute(taskId: string): Promise<void> {
    const task = await this.tasks.findById(taskId);
    if (!task?.enabled) return;

    const run = TaskRun.ofTask(task, null);
    // Stored before looking, so that a run asked for meanwhile sees it.
    await this.runs.save(run);
    if (await this.runs.mustWait(run)) {
      run.skip();
      await this.runs.save(run);
      return;
    }
    await this.executor.execute(run);
  }
}
