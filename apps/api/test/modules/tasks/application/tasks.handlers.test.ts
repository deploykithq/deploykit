import { beforeEach, describe, expect, it } from "vitest";

import { actorWithRole, InMemoryAuditLog } from "../../../shared/application/in-memory";
import { Task } from "../../../../src/modules/tasks/domain/task.entity";
import { TaskRun } from "../../../../src/modules/tasks/domain/task-run.entity";
import { CreateTaskCommand } from "../../../../src/modules/tasks/application/commands/create-task.command";
import { CreateTaskHandler } from "../../../../src/modules/tasks/application/commands/create-task.handler";
import { ExecuteQueuedRunHandler } from "../../../../src/modules/tasks/application/commands/execute-queued-run.handler";
import { ExecuteScheduledTaskHandler } from "../../../../src/modules/tasks/application/commands/execute-scheduled-task.handler";
import { RecoverInterruptedRunsHandler } from "../../../../src/modules/tasks/application/commands/recover-interrupted-runs.handler";
import { RunTaskCommand } from "../../../../src/modules/tasks/application/commands/run-task.command";
import { RunTaskHandler } from "../../../../src/modules/tasks/application/commands/run-task.handler";
import { UpdateTaskCommand } from "../../../../src/modules/tasks/application/commands/update-task.command";
import { UpdateTaskHandler } from "../../../../src/modules/tasks/application/commands/update-task.handler";
import { RunExecutor } from "../../../../src/modules/tasks/application/run-executor";
import { TaskGuard } from "../../../../src/modules/tasks/application/task-guard";
import {
  InMemoryTaskRepository,
  InMemoryTaskRunRepository,
  plainOutputs,
  RecordingEvents,
  ScriptedRunner,
  simpleCalendar,
} from "./in-memory";

import type { TaskTarget } from "../../../../src/modules/tasks/domain/task-target";

/** No database, no tRPC, no mocks: a handler and in-memory ports. */

const actor = actorWithRole("operator");
const app: TaskTarget = { kind: "application", id: "a" };
const input = {
  target: app,
  name: "n",
  command: "c",
  cron: "daily",
  timezone: "UTC",
  enabled: true,
  timeoutSeconds: 9,
};

let tasks: InMemoryTaskRepository;
let runs: InMemoryTaskRunRepository;
let runner: ScriptedRunner;
let events: RecordingEvents;
let executor: RunExecutor;
let log: InMemoryAuditLog;
let guard: TaskGuard;
let done: string[];
let waiting: string[];
let task: Task;

const schedule = {
  apply: async (t: Task) => void done.push(`schedule ${t.cron}`),
  remove: async () => void done.push("unschedule"),
};
const queue = {
  // The worker may take it at once, so it has to be stored already.
  enqueue: async (id: string) => void done.push(runs.rows.has(id) ? "queued" : "queued too soon"),
  waiting: async () => waiting,
};

beforeEach(async () => {
  tasks = new InMemoryTaskRepository();
  runs = new InMemoryTaskRunRepository();
  runner = new ScriptedRunner();
  events = new RecordingEvents();
  executor = new RunExecutor(tasks, runs, runner, plainOutputs, events);
  log = new InMemoryAuditLog();
  guard = new TaskGuard({ roleOn: async () => "operator" }, tasks, {
    namesIn: async (id) => (id === "s" ? ["web"] : null),
  });
  done = [];
  waiting = [];
  task = Task.create(input);
  await tasks.save(task);
});

describe("changing tasks", () => {
  it("stores and schedules nothing if the cron is refused", async () => {
    const create = new CreateTaskHandler(guard, tasks, simpleCalendar, schedule, log);
    const update = new UpdateTaskHandler(guard, tasks, simpleCalendar, schedule, log);
    const before = tasks.rows.get(task.id);
    await expect(
      create.execute(new CreateTaskCommand(actor, { ...input, cron: "x" })),
    ).rejects.toThrow("Bad cron x");
    await expect(
      update.execute(new UpdateTaskCommand(actor, task.id, { cron: "x" })),
    ).rejects.toThrow("Bad cron x");
    expect([...tasks.rows.values()]).toEqual([before]);
    expect(done).toEqual([]);
    expect(log.entries).toEqual([]);
  });

  it("reschedules at once", async () => {
    const update = new UpdateTaskHandler(guard, tasks, simpleCalendar, schedule, log);
    await update.execute(new UpdateTaskCommand(actor, task.id, { cron: null }));
    expect(done).toEqual(["schedule null"]);
  });

  it("queues a run only once it is stored", async () => {
    await new RunTaskHandler(guard, runs, queue, log).execute(new RunTaskCommand(actor, task.id));
    expect(done).toEqual(["queued"]);
  });
});

describe("running", () => {
  const scheduled = () => new ExecuteScheduledTaskHandler(tasks, runs, executor).execute(task.id);
  const stored = () => [...runs.rows.values()];

  it("records a success without bothering anyone", async () => {
    runner.prints = ["a", "b"];
    await scheduled();
    expect(stored()).toMatchObject([{ status: "success", output: "ab", exitCode: 0 }]);
    expect(tasks.rows.get(task.id)!.lastStatus).toBe("success");
    expect(events.told).toEqual(["finished success"]);
  });

  it("tells in the output why it could not start", async () => {
    runner.result = new Error("no image");
    await scheduled();
    expect(stored()).toMatchObject([{ status: "failed", output: "\n[deploykit] no image\n" }]);
    expect(events.told).toEqual(["finished failed", "failed failed"]);
  });

  it("runs one of two asked for at once", async () => {
    const [first, second] = [TaskRun.ofTask(task, "u"), TaskRun.ofTask(task, "u")];
    await runs.save(first);
    await runs.save(second);
    const queued = new ExecuteQueuedRunHandler(runs, executor);
    await Promise.all([queued.execute(second.id), queued.execute(first.id)]);
    expect(stored().map((run) => run.status)).toEqual(["success", "skipped"]);
  });

  it("ends what a restart interrupted, without running it again", async () => {
    const [cut, queued] = [TaskRun.ofTask(task, null), TaskRun.ofCommand(app, "x", 1, "u")];
    await runs.save(cut);
    await runs.save(queued);
    waiting = [queued.id];
    await new RecoverInterruptedRunsHandler(tasks, runs, queue, runner).execute();

    expect(runs.rows.get(cut.id)).toMatchObject({
      status: "failed",
      output: expect.stringContaining("Interrupted"),
    });
    expect(runs.rows.get(queued.id)!.status).toBe("running");
    expect(runner.abandoned).toEqual([cut.id]);
    expect(runner.ran).toEqual([]);
    expect(tasks.rows.get(task.id)!.lastStatus).toBe("failed");
    await scheduled();
    expect(stored().at(-1)!.status).toBe("success");
  });

  it("never runs a task twice at the same time", async () => {
    const going = TaskRun.ofTask(task, "u");
    const next = TaskRun.ofTask(task, "u");
    await runs.save(going);
    await scheduled();
    await runs.save(next);
    await new ExecuteQueuedRunHandler(runs, executor).execute(next.id);
    expect(runner.ran).toEqual([]);
    expect(stored().map((run) => run.status)).toEqual(["running", "skipped", "skipped"]);
    // A skipped run is not an outcome of the task.
    expect(tasks.rows.get(task.id)!.lastStatus).toBeNull();
  });
});
