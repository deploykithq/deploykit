import { TaskRun } from "@/modules/tasks/domain/task-run.entity";

import type { RunQueue } from "@/modules/tasks/domain/run-queue";
import type { TaskRunState } from "@/modules/tasks/domain/task-run.entity";
import type { TaskRunRepository } from "@/modules/tasks/domain/task-run.repository";
import type { TaskAudit } from "@/modules/tasks/application/task-audit";
import type { TaskGuard } from "@/modules/tasks/application/task-guard";
import type { RunTaskCommand } from "./run-task.command";

export class RunTaskHandler {
  constructor(
    private readonly guard: TaskGuard,
    private readonly runs: TaskRunRepository,
    private readonly queue: RunQueue,
    private readonly audit: TaskAudit,
  ) {}

  async execute({ actor, taskId }: RunTaskCommand): Promise<TaskRunState> {
    const task = await this.guard.findOperable(actor, taskId);
    const run = TaskRun.ofTask(task, actor.user.id);
    // Stored first, so that the client can watch it before it starts.
    await this.runs.save(run);
    await this.queue.enqueue(run.id);
    await this.audit.record(actor, {
      action: "task.run",
      resourceType: "task",
      resourceId: task.id,
      resourceName: task.name,
      metadata: { runId: run.id, command: task.command },
    });
    return run.toState();
  }
}
