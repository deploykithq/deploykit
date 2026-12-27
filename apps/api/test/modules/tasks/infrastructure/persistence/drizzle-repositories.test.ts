import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { applications, projects, scheduledTasks, taskRuns } from "../../../../../src/db/schema/index";
import { createTestDb } from "../../../../support/test-db";
import { Task } from "../../../../../src/modules/tasks/domain/task.entity";
import { TaskRun } from "../../../../../src/modules/tasks/domain/task-run.entity";
import { DrizzleTaskRepository } from "../../../../../src/modules/tasks/infrastructure/persistence/drizzle-task.repository";
import { DrizzleTaskRunRepository } from "../../../../../src/modules/tasks/infrastructure/persistence/drizzle-task-run.repository";

import type { DB } from "../../../../../src/db/index";

/** What takes two at once, which the contract tests cannot show. */

let db: DB;
let close: () => Promise<void>;
let task: Task;
let tasks: DrizzleTaskRepository;
let runs: DrizzleTaskRunRepository;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
}, 60_000);
afterAll(() => close?.());

beforeEach(async () => {
  await db.delete(projects);
  const [project] = await db.insert(projects).values({ name: "p" }).returning();
  const [app] = await db
    .insert(applications)
    .values({ projectId: project!.id, name: "a" } as any)
    .returning();
  tasks = new DrizzleTaskRepository(db);
  runs = new DrizzleTaskRunRepository(db);
  task = Task.create({
    target: { kind: "application", id: app!.id },
    name: "n",
    command: "c",
    timezone: "UTC",
    enabled: true,
    timeoutSeconds: 9,
  });
  await tasks.save(task);
});

it("does not undo a run's outcome or another edit", async () => {
  const [one, other] = [(await tasks.findById(task.id))!, (await tasks.findById(task.id))!];
  one.change({ command: "x" });
  other.change({ enabled: false });
  await tasks.save(one);
  await tasks.recordOutcome(task.id, "failed");
  await tasks.save(other);
  expect((await tasks.findById(task.id))!.toState()).toMatchObject({
    command: "x",
    enabled: false,
    lastStatus: "failed",
  });
});

it("makes only the later of two runs wait, even within a millisecond", async () => {
  const pair = [TaskRun.ofTask(task, null), TaskRun.ofTask(task, null)];
  for (const run of pair) await runs.save(run);
  const startedAt = new Date();
  await db.update(taskRuns).set({ startedAt });
  const waits = async () => Promise.all(pair.map((run) => runs.mustWait(run)));
  expect((await waits()).sort()).toEqual([false, true]);
  await db.execute(
    sql`UPDATE task_runs SET started_at = started_at + interval '1 microsecond' WHERE id = ${pair[0]!.id}`,
  );
  expect(await waits()).toEqual([true, false]);
});

it("does not bring back a deleted task", async () => {
  await tasks.delete(task.id);
  await expect(tasks.save(task)).rejects.toThrow("does not exist");
});

it("lets a run end after its service was deleted, and keeps it if only its task was", async () => {
  const run = TaskRun.ofTask(task, null);
  await runs.save(run);
  await db.delete(scheduledTasks);
  const printed = { output: "o", outputTruncated: false };
  run.finish({ exitCode: 0, containerId: null, timedOut: false }, printed, 1);
  await runs.save(run);
  expect((await runs.findById(run.id))!.toState()).toMatchObject({
    status: "success",
    taskId: null,
  });
  await db.delete(projects);
  run.skip();
  await expect(runs.save(run)).resolves.toBeUndefined();
});
