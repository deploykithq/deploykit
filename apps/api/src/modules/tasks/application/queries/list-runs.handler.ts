import type { TaskGuard } from "@/modules/tasks/application/task-guard";
import type { ListRunsQuery } from "./list-runs.query";
import type { TaskRunReadModel } from "./task-run.read-model";

export class ListRunsHandler<TSummary> {
  constructor(
    private readonly guard: TaskGuard,
    private readonly views: TaskRunReadModel<TSummary>,
  ) {}

  async execute({ actor, target, limit, taskId }: ListRunsQuery): Promise<TSummary[]> {
    await this.guard.requireRole(actor, target);
    return this.views.listOf(target, limit, taskId);
  }
}
