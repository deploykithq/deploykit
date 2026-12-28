import { and, desc, eq } from "drizzle-orm";

import { taskRuns } from "@/db/schema/index";
import { ownedBy } from "./owned-by";

import type { DB } from "@/db/index";
import type {
  RunOutputDetail,
  TaskRunReadModel,
} from "@/modules/tasks/application/queries/task-run.read-model";
import type { TaskTarget } from "@/modules/tasks/domain/task-target";

const summariesFrom = (db: DB, target: TaskTarget, limit: number, taskId?: string) =>
  db.query.taskRuns.findMany({
    where: and(ownedBy(taskRuns, target), taskId ? eq(taskRuns.taskId, taskId) : undefined),
    columns: {
      id: true,
      taskId: true,
      taskName: true,
      command: true,
      status: true,
      exitCode: true,
      trigger: true,
      triggeredBy: true,
      startedAt: true,
      finishedAt: true,
      durationMs: true,
    },
    orderBy: [desc(taskRuns.startedAt)],
    limit,
  });

type Summary = Awaited<ReturnType<typeof summariesFrom>>[number];

export class DrizzleTaskRunReadModel implements TaskRunReadModel<Summary> {
  constructor(private readonly db: DB) {}

  listOf(target: TaskTarget, limit: number, taskId?: string): Promise<Summary[]> {
    return summariesFrom(this.db, target, limit, taskId);
  }

  async findOutput(runId: string): Promise<RunOutputDetail | null> {
    return (await this.db.query.taskRuns.findFirst({ where: eq(taskRuns.id, runId) })) ?? null;
  }
}
