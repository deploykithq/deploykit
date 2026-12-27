import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applications,
  auditLogs,
  composeServices,
  databases,
  projectMembers,
  projects,
  scheduledTasks,
  taskRuns,
  users,
} from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `task.*` promises its clients, checked through the real appRouter on a
 * real database. Written against the router as it was before the module
 * existed, so it knows nothing of its layers.
 */

const h = vi.hoisted(() => ({
  db: undefined as any,
  /** Every call to the queue, as [method, ...arguments]. */
  calls: [] as unknown[][],
}));

vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/shared/infrastructure/redis/redis", () => ({
  redis: {},
  isRateLimited: vi.fn(async () => false),
}));
vi.mock("../../../src/shared/infrastructure/queue/job-queue", () => ({
  createQueue: (name: string) =>
    ({
      task: {
        add: async (...args: unknown[]) => h.calls.push(["add", ...args]),
        upsertJobScheduler: async (...args: unknown[]) => h.calls.push(["schedule", ...args]),
        removeJobScheduler: async (...args: unknown[]) => h.calls.push(["unschedule", ...args]),
      },
    })[name] ?? {},
}));

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  ({ appRouter } = await import("../../../src/routers/index"));
}, 60_000);
afterAll(() => close?.());

const MISSING = "00000000-0000-4000-8000-000000000000";

/** Global role and project role: running commands takes both. */
const PEOPLE = {
  outsiderViewer: ["viewer", null],
  outsiderOperator: ["operator", null],
  viewerAsViewer: ["viewer", "viewer"],
  viewerAsOperator: ["viewer", "operator"],
  viewerAsAdmin: ["viewer", "admin"],
  operatorAsViewer: ["operator", "viewer"],
  operatorAsOperator: ["operator", "operator"],
  operatorAsAdmin: ["operator", "admin"],
  globalAdmin: ["admin", null],
} as const;
type Person = keyof typeof PEOPLE;
type Who = Person | "anonymous";
type Target = {
  kind: "application" | "compose" | "database";
  id: string;
  serviceName?: string;
};
type Kind = Target["kind"];

const people = {} as Record<Person, UserT>;
const targets = {} as Record<Kind, Target>;
let foreign: Target;
let taskId: string;
let runId: string;

const as = (who: Who, apiToken: unknown = null) =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: apiToken as any,
  }).task;
type Caller = ReturnType<typeof as>;
const operator = () => as("operatorAsOperator");

const outcome = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (err) => `${err.code}: ${err.message}`,
  );
const audit = () => db.select().from(auditLogs).orderBy(asc(auditLogs.createdAt));
const lastAudit = async () => (await audit()).at(-1);
const taskRow = (id = taskId) =>
  db.query.scheduledTasks.findFirst({ where: eq(scheduledTasks.id, id) });
const runRow = (id: string) => db.query.taskRuns.findFirst({ where: eq(taskRuns.id, id) });

const OWNER = { application: "applicationId", compose: "composeServiceId", database: "databaseId" };
const ownerOf = (target: Target) => ({
  applicationId: null,
  composeServiceId: null,
  databaseId: null,
  serviceName: target.serviceName ?? null,
  [OWNER[target.kind]]: target.id,
});

beforeAll(async () => {
  for (const [name, [role]] of Object.entries(PEOPLE)) {
    const [user] = await db
      .insert(users)
      .values({ email: `${name}@example.com`, password: "x", role })
      .returning();
    people[name as Person] = user!;
  }
});

beforeEach(async () => {
  await db.delete(projects);
  await db.delete(auditLogs);
  const seed = async (name: string) => {
    const [project] = await db.insert(projects).values({ name }).returning();
    const projectId = project!.id;
    const [app] = await db
      .insert(applications)
      .values({ projectId, name: `${name}-app` } as any)
      .returning();
    const [stack] = await db
      .insert(composeServices)
      .values({
        projectId,
        name: `${name}-stack`,
        composeFile: "services:\n  web:\n    image: a\n  db:\n    image: b\n",
      })
      .returning();
    const [database] = await db
      .insert(databases)
      .values({ projectId, name: `${name}-db`, type: "postgresql", internalPort: 5432 } as any)
      .returning();
    return { projectId, app: app!.id, stack: stack!.id, database: database!.id };
  };
  const mine = await seed("mine");
  foreign = { kind: "application", id: (await seed("foreign")).app };
  targets.application = { kind: "application", id: mine.app };
  targets.compose = { kind: "compose", id: mine.stack, serviceName: "web" };
  targets.database = { kind: "database", id: mine.database };
  for (const [name, [, role]] of Object.entries(PEOPLE)) {
    if (!role) continue;
    await db
      .insert(projectMembers)
      .values({ projectId: mine.projectId, userId: people[name as Person].id, role });
  }
  const [task] = await db
    .insert(scheduledTasks)
    .values({
      ...ownerOf(targets.application),
      name: "nightly",
      command: "echo hi",
      cron: "0 4 * * *",
      timezone: "Europe/Madrid",
      timeoutSeconds: 77,
    })
    .returning();
  taskId = task!.id;
  const [run] = await db
    .insert(taskRuns)
    .values({
      ...ownerOf(targets.application),
      taskId,
      taskName: "nightly",
      command: "echo hi",
      status: "success",
      trigger: "schedule",
      exitCode: 0,
      output: "DATABASE_URL=s3cret",
      outputTruncated: true,
      durationMs: 5,
      startedAt: new Date("2026-01-01T00:00:00Z"),
    })
    .returning();
  runId = run!.id;
  h.calls.length = 0;
});

describe("who may do what", () => {
  const OUTSIDER = "NOT_FOUND: Task target not found";
  const GLOBAL = "FORBIDDEN: Operator access required";
  const PROJECT = "FORBIDDEN: Operator access required for this project";
  const OUTPUT = "FORBIDDEN: Operator access required to read command output";
  const everyone = Object.keys(PEOPLE) as Person[];

  const reads: Record<string, (c: Caller) => Promise<unknown>> = {
    list: (c) => c.list({ target: targets.application }),
    listStack: (c) => c.list({ target: targets.compose }),
    listDatabase: (c) => c.list({ target: targets.database }),
    runs: (c) => c.runs({ target: targets.application }),
    runsStack: (c) => c.runs({ target: targets.compose }),
    runsDatabase: (c) => c.runs({ target: targets.database }),
  };
  const writes: Record<string, (c: Caller) => Promise<unknown>> = {
    create: (c) => c.create({ target: targets.application, name: "n", command: "c" }),
    createStack: (c) => c.create({ target: targets.compose, name: "n", command: "c" }),
    createDatabase: (c) => c.create({ target: targets.database, name: "n", command: "c" }),
    update: (c) => c.update({ id: taskId, name: "n" }),
    delete: (c) => c.delete({ id: taskId }),
    runNow: (c) => c.runNow({ id: taskId }),
    runAdHoc: (c) => c.runAdHoc({ target: targets.application, command: "c" }),
    runAdHocStack: (c) => c.runAdHoc({ target: targets.compose, command: "c" }),
    runAdHocDatabase: (c) => c.runAdHoc({ target: targets.database, command: "c" }),
  };
  const all = {
    ...reads,
    ...writes,
    runOutput: (c: Caller) => c.runOutput({ id: runId }),
    previewCron: (c: Caller) => c.previewCron({ cron: "0 4 * * *", timezone: "UTC" }),
  };

  it.each(Object.keys(all))("%s takes a session", async (name) => {
    expect(await outcome(all[name as keyof typeof all](as("anonymous")))).toMatch(/^UNAUTHORIZED/);
  });

  describe.each(everyone)("%s", (who) => {
    const [globalRole, projectRole] = PEOPLE[who];
    const isAdmin = globalRole === "admin";

    it.each(Object.keys(reads))("%s", async (name) => {
      expect(await outcome(reads[name]!(as(who)))).toBe(projectRole || isAdmin ? "ok" : OUTSIDER);
    });

    it.each(Object.keys(writes))("%s", async (name) => {
      const result = await outcome(writes[name]!(as(who)));
      if (globalRole === "viewer") {
        expect(result).toMatch(/^FORBIDDEN/);
        expect(result).not.toBe(PROJECT);
      } else if (!projectRole && !isAdmin) expect(result).toBe(OUTSIDER);
      else expect(result).toBe(projectRole === "viewer" ? PROJECT : "ok");

      if (result !== "ok") {
        expect(h.calls).toEqual([]);
        expect(await audit()).toEqual([]);
        expect(await db.select().from(taskRuns)).toHaveLength(1);
        expect(await db.select().from(scheduledTasks)).toHaveLength(1);
      }
    });

    it("runOutput", async () => {
      const expected =
        !projectRole && !isAdmin ? OUTSIDER : projectRole === "viewer" ? OUTPUT : "ok";
      expect(await outcome(as(who).runOutput({ id: runId }))).toBe(expected);
    });

    it("previewCron", async () => {
      expect(await outcome(all.previewCron(as(who)))).toBe("ok");
    });
  });

  it("does not tell a foreign service from a missing one", async () => {
    const c = operator();
    const missing = { kind: "application" as const, id: MISSING };
    for (const target of [foreign, missing]) {
      expect(await outcome(c.list({ target }))).toBe(OUTSIDER);
      expect(await outcome(c.runs({ target }))).toBe(OUTSIDER);
      expect(await outcome(c.create({ target, name: "n", command: "c" }))).toBe(OUTSIDER);
      expect(await outcome(c.runAdHoc({ target, command: "c" }))).toBe(OUTSIDER);
    }
    await db.update(scheduledTasks).set({ applicationId: foreign.id });
    await db.update(taskRuns).set({ applicationId: foreign.id });
    for (const [task, run] of [
      [taskId, runId],
      [MISSING, MISSING],
    ] as const) {
      expect(await outcome(c.update({ id: task, name: "n" }))).toBe(OUTSIDER);
      expect(await outcome(c.delete({ id: task }))).toBe(OUTSIDER);
      expect(await outcome(c.runNow({ id: task }))).toBe(OUTSIDER);
      expect(await outcome(c.runOutput({ id: run }))).toBe(OUTSIDER);
    }
  });

  it("lets a read token read and nothing else", async () => {
    const reader = as("operatorAsOperator", { id: MISSING, name: "t", scope: "read" });
    for (const call of Object.values(reads)) expect(await outcome(call(reader))).toBe("ok");
    for (const call of Object.values(writes)) {
      expect(await outcome(call(reader))).toMatch(/^FORBIDDEN/);
    }
    expect(h.calls).toEqual([]);
  });

  it("says so when it is the global role that is missing", async () => {
    expect(await outcome(as("viewerAsAdmin").runNow({ id: taskId }))).toBe(GLOBAL);
  });
});

describe("list", () => {
  it("gives whole tasks, newest first, with their next run", async () => {
    const [newer] = await db
      .insert(scheduledTasks)
      .values({
        ...ownerOf(targets.application),
        name: "manual",
        command: "x",
        createdAt: new Date(Date.now() + 60_000),
      })
      .returning();
    const list = await as("viewerAsViewer").list({ target: targets.application });
    expect(list).toEqual([
      { ...newer, nextRunAt: null },
      { ...(await taskRow()), nextRunAt: expect.any(Date) },
    ]);
    // 4:00 in Madrid.
    expect([2, 3]).toContain(list[1]!.nextRunAt!.getUTCHours());
    expect(await as("viewerAsViewer").list({ target: targets.database })).toEqual([]);
  });

  it("has no next run for a disabled task, or one whose cron no longer parses", async () => {
    const next = async () => (await operator().list({ target: targets.application }))[0]!.nextRunAt;
    await db.update(scheduledTasks).set({ enabled: false });
    expect(await next()).toBeNull();
    await db.update(scheduledTasks).set({ enabled: true, cron: "nonsense" });
    expect(await next()).toBeNull();
  });
});

describe("previewCron", () => {
  it("gives the next three runs", async () => {
    const next = await as("outsiderViewer").previewCron({ cron: "*/5 * * * *", timezone: "UTC" });
    expect(next).toHaveLength(3);
    expect(Date.parse(next[1]!) - Date.parse(next[0]!)).toBe(300_000);
    expect(next[0]).toMatch(/^\d{4}-.*Z$/);
  });

  it("explains what is wrong", async () => {
    const preview = (cron: string, timezone = "UTC") =>
      outcome(operator().previewCron({ cron, timezone }));
    expect(await preview("* * *")).toBe(
      "BAD_REQUEST: A cron expression must have exactly 5 fields (minute hour day month weekday); got 3.",
    );
    expect(await preview("99 * * * *")).toMatch(/^BAD_REQUEST: Invalid cron expression/);
    expect(await preview("* * * * *", "Mars/X")).toBe("BAD_REQUEST: Unknown time zone: Mars/X");
  });
});

describe("create", () => {
  it.each(["application", "compose", "database"] as const)("on %s", async (kind) => {
    const target = targets[kind];
    const created = await operator().create({
      target,
      name: " n ",
      command: " do it ",
      cron: "*/5 * * * *",
      timezone: "Asia/Tokyo",
      timeoutSeconds: 9,
    });
    const { nextRunAt, ...row } = created;
    expect(nextRunAt).toBeInstanceOf(Date);
    expect(row).toEqual(await taskRow(created.id));
    expect(row).toEqual({
      ...ownerOf(target),
      id: expect.any(String),
      name: "n",
      command: "do it",
      cron: "*/5 * * * *",
      timezone: "Asia/Tokyo",
      enabled: true,
      timeoutSeconds: 9,
      lastRunAt: null,
      lastStatus: null,
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
    expect(h.calls).toEqual([
      [
        "schedule",
        `task:${row.id}`,
        { pattern: "*/5 * * * *", tz: "Asia/Tokyo" },
        { name: "task", data: { taskId: row.id } },
      ],
    ]);
    expect(await lastAudit()).toMatchObject({
      action: "task.create",
      resourceType: "task",
      resourceId: row.id,
      resourceName: "n",
      metadata: { command: "do it", cron: "*/5 * * * *" },
    });
  });

  it("schedules nothing without a cron, or disabled", async () => {
    const target = targets.application;
    const manual = await operator().create({ target, name: "n", command: "c" });
    expect(manual).toMatchObject({
      cron: null,
      nextRunAt: null,
      timezone: "UTC",
      timeoutSeconds: 300,
    });
    const off = await operator().create({
      target,
      name: "n",
      command: "c",
      cron: "* * * * *",
      enabled: false,
    });
    expect(off.nextRunAt).toBeNull();
    expect(h.calls).toEqual([
      ["unschedule", `task:${manual.id}`],
      ["unschedule", `task:${off.id}`],
    ]);
  });

  it("refuses a bad cron, or a service the stack lacks", async () => {
    const attempt = (target: Target, cron?: string) =>
      outcome(operator().create({ target, name: "n", command: "c", cron }));
    expect(await attempt(targets.application, "* *")).toMatch(/^BAD_REQUEST: A cron expression/);
    const wrong = { ...targets.compose, serviceName: "nope" };
    const message = 'BAD_REQUEST: This stack has no service named "nope". Available: web, db';
    expect(await attempt(wrong, "* *")).toBe(message);
    expect(await outcome(operator().runAdHoc({ target: wrong, command: "c" }))).toBe(message);
    expect(h.calls).toEqual([]);
    expect(await db.select().from(scheduledTasks)).toHaveLength(1);
    expect(await db.select().from(taskRuns)).toHaveLength(1);
  });

  it("says a missing stack is not there, even to an admin", async () => {
    const target = { ...targets.compose, id: MISSING };
    for (const call of [
      as("globalAdmin").create({ target, name: "n", command: "c" }),
      as("globalAdmin").runAdHoc({ target, command: "c" }),
    ]) {
      expect(await outcome(call)).toBe("NOT_FOUND: Task target not found");
    }
  });
});

describe("update", () => {
  it("changes what it is given and reschedules", async () => {
    const before = (await taskRow())!;
    const updated = await operator().update({ id: taskId, command: "new", timeoutSeconds: 5 });
    const { nextRunAt, ...row } = updated;
    expect(nextRunAt).toBeInstanceOf(Date);
    expect(row).toEqual(await taskRow());
    expect(row).toEqual({
      ...before,
      command: "new",
      timeoutSeconds: 5,
      updatedAt: expect.any(Date),
    });
    expect(row.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(h.calls).toEqual([
      [
        "schedule",
        `task:${taskId}`,
        { pattern: "0 4 * * *", tz: "Europe/Madrid" },
        { name: "task", data: { taskId } },
      ],
    ]);
    expect(await lastAudit()).toMatchObject({
      action: "task.update",
      resourceType: "task",
      resourceId: taskId,
      resourceName: "nightly",
    });
  });

  it("takes the schedule away with the cron, or when disabled", async () => {
    expect(await operator().update({ id: taskId, enabled: false })).toMatchObject({
      enabled: false,
      cron: "0 4 * * *",
      nextRunAt: null,
    });
    expect(await operator().update({ id: taskId, enabled: true, cron: null })).toMatchObject({
      cron: null,
      nextRunAt: null,
    });
    expect(h.calls).toEqual([
      ["unschedule", `task:${taskId}`],
      ["unschedule", `task:${taskId}`],
    ]);
  });

  it("refuses a bad cron and changes nothing", async () => {
    const before = await taskRow();
    expect(await outcome(operator().update({ id: taskId, name: "n", cron: "x" }))).toMatch(
      /^BAD_REQUEST: A cron expression/,
    );
    expect(await taskRow()).toEqual(before);
    expect(h.calls).toEqual([]);
  });
});

it("delete keeps the history", async () => {
  expect(await operator().delete({ id: taskId })).toEqual({ success: true });
  expect(await taskRow()).toBeUndefined();
  expect(h.calls).toEqual([["unschedule", `task:${taskId}`]]);
  expect(await runRow(runId)).toMatchObject({ taskId: null, taskName: "nightly" });
  expect(await lastAudit()).toMatchObject({
    action: "task.delete",
    resourceId: taskId,
    resourceName: "nightly",
  });
});

describe("running", () => {
  const FRESH = {
    status: "running",
    trigger: "manual",
    exitCode: null,
    output: null,
    outputTruncated: false,
    containerId: null,
    startedAt: expect.any(Date),
    finishedAt: null,
    durationMs: null,
  };

  it("runNow records the run, then queues it", async () => {
    await db.update(scheduledTasks).set({ enabled: false });
    const run = await operator().runNow({ id: taskId });
    expect(run).toEqual(await runRow(run.id));
    expect(run).toEqual({
      ...FRESH,
      ...ownerOf(targets.application),
      id: expect.any(String),
      taskId,
      taskName: "nightly",
      command: "echo hi",
      timeoutSeconds: 77,
      triggeredBy: people.operatorAsOperator.id,
    });
    expect(h.calls).toEqual([["add", "task", { runId: run.id }]]);
    expect(await lastAudit()).toMatchObject({
      action: "task.run",
      resourceType: "task",
      resourceId: taskId,
      resourceName: "nightly",
      metadata: { runId: run.id, command: "echo hi" },
    });
  });

  it.each(["application", "compose", "database"] as const)("runAdHoc on %s", async (kind) => {
    const target = targets[kind];
    const run = await operator().runAdHoc({ target, command: " ls ", timeoutSeconds: 3 });
    expect(run).toEqual(await runRow(run.id));
    expect(run).toEqual({
      ...FRESH,
      ...ownerOf(target),
      id: expect.any(String),
      taskId: null,
      taskName: null,
      command: "ls",
      timeoutSeconds: 3,
      triggeredBy: people.operatorAsOperator.id,
    });
    expect(h.calls).toEqual([["add", "task", { runId: run.id }]]);
    expect(await lastAudit()).toMatchObject({
      action: "task.run_adhoc",
      resourceType: "task",
      resourceId: run.id,
      resourceName: null,
      metadata: { command: "ls", target },
    });
  });
});

describe("history", () => {
  it("lists runs newest first, without their output", async () => {
    const adHoc = await operator().runAdHoc({ target: targets.application, command: "ls" });
    const runs = await as("viewerAsViewer").runs({ target: targets.application });
    expect(runs.map((r) => r.id)).toEqual([adHoc.id, runId]);
    expect(runs[1]).toEqual({
      id: runId,
      taskId,
      taskName: "nightly",
      command: "echo hi",
      status: "success",
      exitCode: 0,
      trigger: "schedule",
      triggeredBy: null,
      startedAt: new Date("2026-01-01T00:00:00Z"),
      finishedAt: null,
      durationMs: 5,
    });
    const ids = async (filter: object) =>
      (await operator().runs({ target: targets.application, ...filter })).map((r) => r.id);
    expect(await ids({ taskId })).toEqual([runId]);
    expect(await ids({ limit: 1 })).toEqual([adHoc.id]);
    // A task of another service finds nothing.
    expect(await operator().runs({ target: targets.database, taskId })).toEqual([]);
  });

  it("gives the output of one", async () => {
    expect(await operator().runOutput({ id: runId })).toEqual({
      id: runId,
      status: "success",
      exitCode: 0,
      output: "DATABASE_URL=s3cret",
      outputTruncated: true,
      durationMs: 5,
    });
    await db.update(taskRuns).set({ output: null });
    expect((await operator().runOutput({ id: runId })).output).toBe("");
  });
});
