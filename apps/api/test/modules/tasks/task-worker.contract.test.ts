import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applications,
  composeServices,
  databases,
  projects,
  scheduledTasks,
  taskRuns,
} from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";

/**
 * What happens to a job of the `task` queue: the real worker on a real
 * database, with only BullMQ, Docker, the socket and notifications faked.
 * Written against the worker as it was before the module existed; only the
 * way it is imported has changed since.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  return {
    db: undefined as any,
    process: undefined as unknown as (job: unknown) => Promise<void>,
    options: undefined as any,
    /** Containers run, as [server, spec]. */
    ran: [] as [string, any][],
    run: undefined as unknown as (onLog: (chunk: string) => void) => Promise<any>,
    emitted: [] as unknown[][],
    notified: [] as any[],
  };
});

vi.mock("bullmq", async (orig) => ({
  ...(await orig<typeof import("bullmq")>()),
  Worker: class {
    constructor(queue: string, processor: any, options: any) {
      h.process = processor;
      h.options = { queue, ...options };
    }
    on() {}
    async run() {}
  },
}));
vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/shared/infrastructure/redis/redis", () => ({
  redis: {},
  isRateLimited: vi.fn(),
}));
vi.mock("../../../src/shared/infrastructure/queue/job-queue", () => ({
  createQueue: (name: string) => ({ task: { getJobs: async () => [] } })[name] ?? {},
}));
vi.mock("../../../src/shared/infrastructure/realtime/socket", () => ({
  emitTaskLog: (...args: unknown[]) => h.emitted.push(["log", ...args]),
  emitTaskStatus: (...args: unknown[]) => h.emitted.push(["status", ...args]),
}));
vi.mock("../../../src/modules/notifications/infrastructure/runtime/notifier", () => ({
  fireNotification: async (event: unknown) => {
    h.notified.push(event);
    throw new Error("nobody listens");
  },
}));
vi.mock("../../../src/shared/infrastructure/docker/docker-for-server", () => ({
  getDockerForServer: async (id: string | null) => ({
    docker: {
      runOneOff: (spec: any, onLog: any) => {
        h.ran.push([id ? "remote" : "local", spec]);
        return h.run(onLog);
      },
    },
  }),
}));
vi.mock("../../../src/shared/infrastructure/compose/compose-for-server", () => ({
  getComposeRunnerForServer: async (id: string | null) => ({
    runner: {
      runOneOff: ({ onLog, ...spec }: any) => {
        h.ran.push([id ? "remote" : "local", spec]);
        return h.run(onLog);
      },
    },
  }),
}));

let db: DB;
let close: () => Promise<void>;
let projectId: string;
let appId: string;
let taskId: string;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  const { startTaskWorker } = await import("../../../src/modules/tasks/tasks.module");
  await startTaskWorker();
}, 60_000);
afterAll(() => close?.());

const exits =
  (exitCode: number, output = "", timedOut = false) =>
  async (onLog: (chunk: string) => void) => {
    if (output) onLog(output);
    return { exitCode, containerId: "c1", timedOut };
  };
const runs = () => db.select().from(taskRuns).orderBy(asc(taskRuns.startedAt));
// Each a little later than the one before: at the same instant, which goes first
// is down to their ids.
let lastStart = 0;
const addRun = async (values: object) => {
  lastStart = Math.max(Date.now(), lastStart + 1);
  const [run] = await db
    .insert(taskRuns)
    .values({
      command: "cmd",
      trigger: "manual",
      applicationId: appId,
      startedAt: new Date(lastStart),
      ...values,
    })
    .returning();
  return run!.id;
};
const runOf = async (id: string) =>
  (await db.query.taskRuns.findFirst({ where: eq(taskRuns.id, id) }))!;
const fire = (data: object) => h.process({ id: "1", data });

beforeEach(async () => {
  await db.delete(projects);
  const { encrypt, encryptEnvVars } =
    await import("../../../src/shared/infrastructure/security/encryption");
  [projectId] = (await db.insert(projects).values({ name: "p" }).returning()).map((p) => p.id) as [
    string,
  ];
  const [app] = await db
    .insert(applications)
    .values({
      projectId,
      name: "app",
      containerImage: "dk-app:1",
      envVars: encryptEnvVars({ KEY: "value" }),
      volumes: ["v:/data"],
    } as any)
    .returning();
  appId = app!.id;
  await db.insert(databases).values({
    projectId,
    name: "db",
    type: "postgresql",
    version: "16",
    dbUser: "u",
    databaseName: "d",
    dbPassword: encrypt("pw"),
    internalPort: 5432,
  } as any);
  await db.insert(composeServices).values({
    projectId,
    name: "stack",
    composeFile: "services:\n  web:\n    image: a\n",
  });
  const [task] = await db
    .insert(scheduledTasks)
    .values({
      applicationId: appId,
      name: "nightly",
      command: "cmd",
      cron: "* * * * *",
      timeoutSeconds: 7,
    })
    .returning();
  taskId = task!.id;
  h.ran = [];
  h.emitted = [];
  h.notified = [];
  h.run = exits(0, "hello");
});

it("takes three jobs of the task queue at a time", () => {
  expect(h.options).toMatchObject({ queue: "task", concurrency: 3 });
});

describe("a scheduled job", () => {
  it("runs the task and records how it went", async () => {
    await fire({ taskId });
    const [run] = await runs();
    expect(run).toMatchObject({
      applicationId: appId,
      composeServiceId: null,
      databaseId: null,
      serviceName: null,
      taskId,
      taskName: "nightly",
      command: "cmd",
      timeoutSeconds: 7,
      trigger: "schedule",
      triggeredBy: null,
      status: "success",
      exitCode: 0,
      containerId: "c1",
      output: "hello",
      outputTruncated: false,
      finishedAt: expect.any(Date),
      durationMs: expect.any(Number),
    });
    expect(await db.query.scheduledTasks.findFirst()).toMatchObject({
      lastStatus: "success",
      lastRunAt: expect.any(Date),
    });
    expect(h.emitted).toEqual([
      ["log", run!.id, "hello"],
      ["status", run!.id, "success", 0],
    ]);
    expect(h.notified).toEqual([]);
  });

  it("does nothing if the task is gone or disabled", async () => {
    await fire({ taskId: "00000000-0000-4000-8000-000000000000" });
    await fire({});
    await db.update(scheduledTasks).set({ enabled: false });
    await fire({ taskId });
    expect(await runs()).toEqual([]);
    expect(h.ran).toEqual([]);
  });

  it("is skipped while the previous run goes on", async () => {
    await addRun({ taskId });
    await fire({ taskId });
    expect(h.ran).toEqual([]);
    expect((await runs()).at(-1)).toMatchObject({
      taskId,
      taskName: "nightly",
      status: "skipped",
      trigger: "schedule",
      durationMs: 0,
      finishedAt: expect.any(Date),
    });
  });
});

describe("a manual job", () => {
  it("runs the command it was given, not the task's current one", async () => {
    const id = await addRun({ taskId, command: "older", timeoutSeconds: 3 });
    await fire({ runId: id });
    expect(h.ran[0]![1]).toMatchObject({
      cmd: ["/bin/sh", "-lc", "older"],
      timeoutMs: 3000,
    });
    expect((await runOf(id)).status).toBe("success");
  });

  it("is skipped if another run of its task goes on", async () => {
    await addRun({ taskId });
    const id = await addRun({ taskId });
    await fire({ runId: id });
    expect(h.ran).toEqual([]);
    expect(await runOf(id)).toMatchObject({ status: "skipped", durationMs: 0 });
  });

  it("never waits for others without a task", async () => {
    await addRun({});
    const id = await addRun({});
    await fire({ runId: id });
    expect((await runOf(id)).status).toBe("success");
  });

  it("does nothing if the run is gone", async () => {
    await fire({ runId: "00000000-0000-4000-8000-000000000000" });
    expect(h.ran).toEqual([]);
  });
});

it("runs one of two asked for at once", async () => {
  const [first, second] = [await addRun({ taskId }), await addRun({ taskId })];
  await Promise.all([fire({ runId: first }), fire({ runId: second })]);
  expect([(await runOf(first)).status, (await runOf(second)).status]).toEqual([
    "success",
    "skipped",
  ]);
});

it("lets a task run again after a restart cut it short", async () => {
  const cut = await addRun({ taskId, output: "so far" });
  const { startTaskWorker } = await import("../../../src/modules/tasks/tasks.module");
  await startTaskWorker();
  expect(await runOf(cut)).toMatchObject({
    status: "failed",
    exitCode: null,
    output: "so far\n[deploykit] Interrupted: DeployKit restarted while this was running.\n",
  });
  expect(h.options).toMatchObject({ autorun: false, maxStalledCount: 0 });
  await fire({ taskId });
  expect((await runs()).at(-1)!.status).toBe("success");
});

describe("where it runs", () => {
  it("an application: its image, variables and volumes, never as a replica", async () => {
    const id = await addRun({});
    await fire({ runId: id });
    expect(h.ran).toEqual([
      [
        "local",
        {
          name: `dk-oneoff-${id.slice(0, 8)}`,
          image: "dk-app:1",
          cmd: ["/bin/sh", "-lc", "cmd"],
          env: ["KEY=value"],
          volumes: ["v:/data"],
          labels: {
            "deploykit.managed": "true",
            "deploykit.oneoff": "true",
            "deploykit.run": id,
          },
          networkName: "deploykit-network",
          timeoutMs: 300_000,
        },
      ],
    ]);
  });

  it("a database: a client next to it, without its volume", async () => {
    const database = (await db.query.databases.findFirst())!;
    await fire({ runId: await addRun({ applicationId: null, databaseId: database.id }) });
    const spec = h.ran[0]![1];
    expect(spec.env).toEqual([
      "DK_DB_HOST=dk-db",
      "DK_DB_PORT=5432",
      "DK_DB_USER=u",
      "DK_DB_NAME=d",
      "DK_DB_PASSWORD=pw",
      "PGPASSWORD=pw",
    ]);
    expect(spec).not.toHaveProperty("volumes");
  });

  it("a stack: one of its services", async () => {
    const stack = (await db.query.composeServices.findFirst())!;
    const owner = { applicationId: null, composeServiceId: stack.id };
    await fire({ runId: await addRun({ ...owner, serviceName: "web" }) });
    expect(h.ran).toEqual([
      [
        "local",
        {
          stackId: stack.id,
          stackName: "stack",
          serviceName: "web",
          command: "cmd",
          timeoutMs: 300_000,
        },
      ],
    ]);
    const gone = await addRun({ ...owner, serviceName: "old" });
    await fire({ runId: gone });
    expect(await runOf(gone)).toMatchObject({
      status: "failed",
      output: '\n[deploykit] This stack has no service named "old". Available: web\n',
    });
  });
});

describe("a run that does not succeed", () => {
  it("fails with its exit code, and says so", async () => {
    h.run = exits(3, "boom");
    const id = await addRun({ taskId, taskName: "nightly" });
    await fire({ runId: id });
    expect(await runOf(id)).toMatchObject({ status: "failed", exitCode: 3, output: "boom" });
    expect(await db.query.scheduledTasks.findFirst()).toMatchObject({ lastStatus: "failed" });
    expect(h.notified).toEqual([
      {
        event: "task.failed",
        projectId,
        title: "Task failed: nightly",
        message: '"cmd" exited with code 3.',
        meta: { taskRunId: id, command: "cmd", exitCode: 3 },
      },
    ]);
  });

  it("times out", async () => {
    h.run = exits(137, "a", true);
    const id = await addRun({});
    await fire({ runId: id });
    expect(await runOf(id)).toMatchObject({
      status: "timed_out",
      exitCode: 137,
      output: "a\n[deploykit] Command timed out and was killed.\n",
    });
    expect(h.emitted.at(-1)).toEqual(["status", id, "timed_out", 137]);
    expect(h.notified[0]).toMatchObject({
      title: "Task failed: Ad-hoc command",
      message: '"cmd" timed out.',
    });
  });

  it("explains why it could not start", async () => {
    h.run = async () => {
      throw new Error("no shell");
    };
    const id = await addRun({});
    await fire({ runId: id });
    expect(await runOf(id)).toMatchObject({
      status: "failed",
      exitCode: null,
      containerId: null,
      output: "\n[deploykit] no shell\n",
    });
    expect(h.notified[0].message).toBe('"cmd" exited with code unknown.');

    await db.update(applications).set({ containerImage: null });
    const undeployed = await addRun({});
    await fire({ runId: undeployed });
    expect((await runOf(undeployed)).output).toContain(
      'Application "app" has no image yet — deploy it once before running commands.',
    );
  });
});

describe("history", () => {
  const many = (count: number, values: object) =>
    db.insert(taskRuns).values(
      Array.from({ length: count }, (_, i) => ({
        command: `${i}`,
        trigger: "manual",
        status: "success",
        applicationId: appId,
        startedAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
        ...values,
      })),
    );

  it("keeps the 50 newest runs of a task, and of a service's own commands", async () => {
    await many(52, { taskId });
    await many(52, {});
    await fire({ taskId });
    const of = async (id: string | null) => (await runs()).filter((run) => run.taskId === id);
    expect(await of(taskId)).toHaveLength(50);
    expect((await of(taskId))[0]!.command).toBe("3");
    expect(await of(null)).toHaveLength(52);
    await fire({ runId: await addRun({}) });
    expect(await of(null)).toHaveLength(50);
  });

  it("stores the output while it runs", async () => {
    let finish!: () => void;
    h.run = async (onLog) => {
      onLog("so far");
      await new Promise<void>((resolve) => (finish = resolve));
      return { exitCode: 0, containerId: null, timedOut: false };
    };
    const id = await addRun({});
    const running = fire({ runId: id });
    await vi.waitFor(async () => expect((await runOf(id)).output).toBe("so far"), 4000);
    expect((await runOf(id)).status).toBe("running");
    finish();
    await running;
    expect((await runOf(id)).status).toBe("success");
  });
});
