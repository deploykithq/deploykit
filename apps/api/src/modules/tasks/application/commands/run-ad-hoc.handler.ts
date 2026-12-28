import { TaskRun } from "@/modules/tasks/domain/task-run.entity";

import type { RunQueue } from "@/modules/tasks/domain/run-queue";
import type { TaskRunState } from "@/modules/tasks/domain/task-run.entity";
import type { TaskRunRepository } from "@/modules/tasks/domain/task-run.repository";
import type { TaskAudit } from "@/modules/tasks/application/task-audit";
import type { TaskGuard } from "@/modules/tasks/application/task-guard";
import type { RunAdHocCommand } from "./run-ad-hoc.command";

/** Runs a command that belongs to no task. */
export class RunAdHocHandler {
  constructor(
    private readonly guard: TaskGuard,
    private readonly runs: TaskRunRepository,
    private readonly queue: RunQueue,
    private readonly audit: TaskAudit,
  ) {}

  async execute(input: RunAdHocCommand): Promise<TaskRunState> {
    const { actor, target, command, timeoutSeconds } = input;
    await this.guard.assertCanRunIn(actor, target);
    const run = TaskRun.ofCommand(target, command, timeoutSeconds, actor.user.id);
    // Stored first, so that the client can watch it before it starts.
    await this.runs.save(run);
    await this.queue.enqueue(run.id);
    await this.audit.record(actor, {
      action: "task.run_adhoc",
      resourceType: "task",
      resourceId: run.id,
      metadata: { command, target },
    });
    return run.toState();
  }
}
