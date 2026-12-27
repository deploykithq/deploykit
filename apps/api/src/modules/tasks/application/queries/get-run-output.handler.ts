import { DomainError } from "@/shared/domain/errors";
import { canViewSecrets } from "@/shared/domain/project-role";
import { targetOf } from "@/modules/tasks/domain/task-target";
import { targetNotFound } from "@/modules/tasks/application/task-guard";

import type { TaskOwner } from "@/modules/tasks/domain/task-target";
import type { TaskGuard } from "@/modules/tasks/application/task-guard";
import type { GetRunOutputQuery } from "./get-run-output.query";
import type { RunOutputDetail, TaskRunReadModel } from "./task-run.read-model";

export type RunOutputView = Omit<RunOutputDetail, keyof TaskOwner | "output"> & {
  output: string;
};

export class GetRunOutputHandler {
  constructor(
    private readonly guard: TaskGuard,
    private readonly views: TaskRunReadModel<unknown>,
  ) {}

  async execute({ actor, runId }: GetRunOutputQuery): Promise<RunOutputView> {
    const run = await this.views.findOutput(runId);
    if (!run) throw targetNotFound();
    // A migration may print a connection string.
    if (!canViewSecrets(await this.guard.requireRole(actor, targetOf(run)))) {
      throw new DomainError("FORBIDDEN", "Operator access required to read command output");
    }
    const { id, status, exitCode, output, outputTruncated, durationMs } = run;
    return { id, status, exitCode, output: output ?? "", outputTruncated, durationMs };
  }
}
