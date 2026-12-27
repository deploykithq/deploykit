import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";

import { taskRuns } from "../../../../db/schema/index";
import { changedFields } from "../../../../shared/infrastructure/changed-fields";
import { TaskRun } from "../../domain/task-run.entity";
import { targetOf } from "../../domain/task-target";
import { ownedBy } from "./owned-by";

import type { DB } from "../../../../db/index";
import type { TaskRunT } from "../../../../db/schema/index";
import type { TaskRunRepository } from "../../domain/task-run.repository";

export class DrizzleTaskRunRepository implements TaskRunRepository {
  /** Each run's row as last read or written, so `save` writes only changes. */
  private readonly stored = new WeakMap<TaskRun, TaskRunT>();

  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<TaskRun | null> {
    const row = await this.db.query.taskRuns.findFirst({ where: eq(taskRuns.id, id) });
    if (!row) return null;
    const run = new TaskRun(row);
    this.stored.set(run, this.toOrm(run));
    return run;
  }

  async save(run: TaskRun): Promise<void> {
    const row = this.toOrm(run);
    const before = this.stored.get(run);
    if (before) {
      await this.db.update(taskRuns).set(changedFields(before, row)).where(eq(taskRuns.id, run.id));
    } else {
      await this.db.insert(taskRuns).values(row);
    }
    this.stored.set(run, row);
  }

  async isRunning(taskId: string, exceptId?: string): Promise<boolean> {
    const other = await this.db.query.taskRuns.findFirst({
      where: and(
        eq(taskRuns.taskId, taskId),
        eq(taskRuns.status, "running"),
        exceptId ? ne(taskRuns.id, exceptId) : undefined,
      ),
      columns: { id: true },
    });
    return other !== undefined;
  }

  async prune(run: TaskRun, keep: number): Promise<void> {
    const alike = run.taskId
      ? eq(taskRuns.taskId, run.taskId)
      : and(isNull(taskRuns.taskId), ownedBy(taskRuns, targetOf(run.toState())));
    const old = this.db
      .select({ id: taskRuns.id })
      .from(taskRuns)
      .where(alike)
      .orderBy(desc(taskRuns.startedAt))
      .offset(keep);
    await this.db.delete(taskRuns).where(inArray(taskRuns.id, old));
  }

  /** Same names on both sides. A column the entity lacks is a type error here. */
  private toOrm(run: TaskRun): TaskRunT {
    return run.toState();
  }
}
