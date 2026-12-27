import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";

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
    return row ? this.toDomain(row) : null;
  }

  async listUnfinished(): Promise<TaskRun[]> {
    const rows = await this.db.query.taskRuns.findMany({ where: eq(taskRuns.status, "running") });
    return rows.map((row) => this.toDomain(row));
  }

  async save(run: TaskRun): Promise<void> {
    const row = this.toOrm(run);
    const before = this.stored.get(run);
    if (before) {
      const changes = changedFields(before, row);
      // Drizzle refuses to set nothing.
      if (Object.keys(changes).length === 0) return;
      await this.db.update(taskRuns).set(changes).where(eq(taskRuns.id, run.id));
    } else {
      await this.db.insert(taskRuns).values(row);
    }
    this.stored.set(run, row);
  }

  async mustWait(run: TaskRun): Promise<boolean> {
    if (!run.taskId) return false;
    // Compared in the database: a Date drops the microseconds of its times.
    const [earlier] = await this.db
      .select({ id: taskRuns.id })
      .from(taskRuns)
      .where(
        and(
          eq(taskRuns.taskId, run.taskId),
          eq(taskRuns.status, "running"),
          sql`(${taskRuns.startedAt}, ${taskRuns.id}) <
            (SELECT mine.started_at, mine.id FROM ${taskRuns} mine WHERE mine.id = ${run.id})`,
        ),
      )
      .limit(1);
    return earlier !== undefined;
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

  private toDomain(row: TaskRunT): TaskRun {
    const run = new TaskRun(row);
    this.stored.set(run, this.toOrm(run));
    return run;
  }

  /** Same names on both sides. A column the entity lacks is a type error here. */
  private toOrm(run: TaskRun): TaskRunT {
    return run.toState();
  }
}
