import { desc, eq } from "drizzle-orm";

import { scheduledTasks } from "../../../../db/schema/index";
import { changedFields } from "../../../../shared/infrastructure/changed-fields";
import { Task } from "../../domain/task.entity";
import { ownedBy } from "./owned-by";

import type { DB } from "../../../../db/index";
import type { ScheduledTaskT } from "../../../../db/schema/index";
import type { TaskRepository } from "../../domain/task.repository";
import type { TaskTarget } from "../../domain/task-target";

export class DrizzleTaskRepository implements TaskRepository {
  /** Each task's row as last read or written, so `save` writes only changes. */
  private readonly stored = new WeakMap<Task, ScheduledTaskT>();

  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<Task | null> {
    const row = await this.db.query.scheduledTasks.findFirst({
      where: eq(scheduledTasks.id, id),
    });
    return row ? this.toDomain(row) : null;
  }

  async listOf(target: TaskTarget): Promise<Task[]> {
    const rows = await this.db.query.scheduledTasks.findMany({
      where: ownedBy(scheduledTasks, target),
      orderBy: [desc(scheduledTasks.createdAt)],
    });
    return rows.map((row) => this.toDomain(row));
  }

  async save(task: Task): Promise<void> {
    const row = this.toOrm(task);
    const before = this.stored.get(task);
    if (before) {
      const updated = await this.db
        .update(scheduledTasks)
        .set(changedFields(before, row))
        .where(eq(scheduledTasks.id, task.id))
        .returning({ id: scheduledTasks.id });
      if (updated.length === 0) throw new Error(`Task ${task.id} does not exist`);
    } else {
      await this.db.insert(scheduledTasks).values(row);
    }
    this.stored.set(task, row);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(scheduledTasks).where(eq(scheduledTasks.id, id));
  }

  async recordOutcome(taskId: string, status: string): Promise<void> {
    await this.db
      .update(scheduledTasks)
      .set({ lastRunAt: new Date(), lastStatus: status })
      .where(eq(scheduledTasks.id, taskId));
  }

  private toDomain(row: ScheduledTaskT): Task {
    const task = new Task(row);
    this.stored.set(task, this.toOrm(task));
    return task;
  }

  /** Same names on both sides. A column the entity lacks is a type error here. */
  private toOrm(task: Task): ScheduledTaskT {
    return task.toState();
  }
}
