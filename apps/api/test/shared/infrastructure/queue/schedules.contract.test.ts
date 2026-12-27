import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import * as schema from "../../../../src/db/schema/index";
import { createTestDb } from "../../../support/test-db";

import type { DB } from "../../../../src/db/index";

/**
 * The queues, and what each boot leaves scheduled in them. BullMQ is faked and
 * the database is real. Written against `lib/redis.ts` and
 * `lib/task-scheduler.ts` as they were before each module had its own;
 * since then a failure in one no longer leaves the others out.
 */

const h = vi.hoisted(() => ({
  db: undefined as unknown as DB,
  queues: {} as Record<string, unknown>,
  /** By queue, then by id. */
  scheduled: {} as Record<string, Map<string, unknown[]>>,
  away: "",
}));

vi.mock("../../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("ioredis", () => ({ default: class {} }));
vi.mock("bullmq", () => ({
  Worker: class {},
  Queue: class {
    constructor(
      readonly name: string,
      { defaultJobOptions }: { defaultJobOptions: unknown },
    ) {
      h.queues[name] = defaultJobOptions;
      h.scheduled[name] = new Map();
    }
    private jobs() {
      if (h.away === this.name) throw new Error("Redis is away");
      return h.scheduled[this.name]!;
    }
    async upsertJobScheduler(id: string, ...how: unknown[]) {
      this.jobs().set(id, how);
    }
    async removeJobScheduler(id: string) {
      this.jobs().delete(id);
    }
    async getJobSchedulers() {
      return [...this.jobs().keys()].map((key) => ({ key }));
    }
  },
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let reconcile: () => Promise<unknown>;
let close: () => Promise<void>;

beforeAll(async () => {
  const test = await createTestDb();
  ({ close } = test);
  h.db = test.db;
  const { restoreTaskSchedules } = await import("../../../../src/modules/tasks/tasks.module");
  const { restoreBackupSchedules } =
    await import("../../../../src/modules/databases/databases.module");
  const { restoreGameBackupSchedules } =
    await import("../../../../src/modules/game-servers/game-servers.module");
  await import("../../../../src/modules/applications/applications.module");
  await import("../../../../src/modules/compose/compose.module");
  // As `index.ts` does.
  reconcile = () =>
    Promise.allSettled([
      restoreTaskSchedules(),
      restoreBackupSchedules(),
      restoreGameBackupSchedules(),
    ]);

  await h.db.insert(schema.projects).values({ id: id(1), name: "p" });
  await h.db.insert(schema.applications).values({
    id: id(2),
    projectId: id(1),
    name: "app",
  } as typeof schema.applications.$inferInsert);
  const task = { applicationId: id(2), command: "true", timezone: "Europe/Madrid" };
  await h.db.insert(schema.scheduledTasks).values([
    { ...task, id: id(10), name: "nightly", cron: "0 2 * * *" },
    { ...task, id: id(11), name: "by hand", cron: null },
    { ...task, id: id(12), name: "off", cron: "0 3 * * *", enabled: false },
    { ...task, id: id(13), name: "wrong", cron: "99 * * * *" },
  ]);
  const database = { projectId: id(1), type: "postgresql", internalPort: 5432 };
  await h.db.insert(schema.databases).values([
    { ...database, id: id(20), name: "a", backupEnabled: true, backupCron: "0 4 * * *" },
    { ...database, id: id(21), name: "b", backupEnabled: false, backupCron: "0 4 * * *" },
    { ...database, id: id(22), name: "c", backupEnabled: true, backupCron: "nonsense" },
    { ...database, id: id(23), name: "d", backupEnabled: true, backupCron: null },
  ]);
  const game = { projectId: id(1), gameId: "x", gameName: "x", specVersion: "1" };
  await h.db.insert(schema.gameServers).values(
    [
      { ...game, id: id(30), name: "g", backupEnabled: true, backupCron: "0 5 * * *" },
      { ...game, id: id(31), name: "h", backupEnabled: false, backupCron: "0 5 * * *" },
      { ...game, id: id(32), name: "i", backupEnabled: true, backupCron: "bad" },
    ].map((row) => ({ ...row, spec: {}, image: "x", memoryMb: 1 })) as never,
  );
}, 60_000);
afterAll(() => close());

beforeEach(() => {
  h.away = "";
  for (const jobs of Object.values(h.scheduled)) jobs.clear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const left = () =>
  Object.fromEntries(
    Object.entries(h.scheduled)
      .map(([name, jobs]) => [name, Object.fromEntries(jobs)] as const)
      .filter(([, jobs]) => Object.keys(jobs).length > 0),
  );

const TASKS = {
  [`task:${id(10)}`]: [
    { pattern: "0 2 * * *", tz: "Europe/Madrid" },
    { name: "task", data: { taskId: id(10) } },
  ],
};
const BACKUPS = {
  [`backup:${id(20)}`]: [
    { pattern: "0 4 * * *" },
    { name: "backup", data: { databaseId: id(20) } },
  ],
};
const GAME_BACKUPS = {
  [`gamebackup:${id(30)}`]: [
    { pattern: "0 5 * * *" },
    { name: "backup", data: { gameServerId: id(30), trigger: "schedule" } },
  ],
};

describe("the queues", () => {
  it("try a failed backup again, and nothing else", () => {
    const keep = (removeOnComplete: number, removeOnFail: number) => ({
      removeOnComplete: { count: removeOnComplete },
      removeOnFail: { count: removeOnFail },
    });
    expect(h.queues).toEqual({
      deploy: { ...keep(50, 20), attempts: 1 },
      "compose-deploy": { ...keep(50, 20), attempts: 1 },
      task: { ...keep(100, 50), attempts: 1 },
      "game-backup": { ...keep(100, 50), attempts: 1 },
      backup: { ...keep(100, 50), attempts: 3, backoff: { type: "exponential", delay: 5000 } },
    });
  });
});

describe("what is scheduled after a boot", () => {
  it("is what the database says, without what is off, unscheduled or wrong", async () => {
    await reconcile();
    expect(left()).toEqual({ task: TASKS, backup: BACKUPS, "game-backup": GAME_BACKUPS });
    expect(
      vi
        .mocked(console.error)
        .mock.calls.map(([text]) => text)
        .sort(),
    ).toEqual([
      expect.stringContaining(`Database ${id(22)} has an invalid backup cron`),
      expect.stringContaining(`Game server ${id(32)} has an invalid backup cron`),
      expect.stringContaining(`Task ${id(13)} has an invalid cron`),
    ]);
  });

  it("forgets what is gone, and leaves alone what is not its own", async () => {
    h.scheduled["task"]!.set("task:gone", []).set("other:1", []);
    h.scheduled["task"]!.set(`task:${id(10)}`, [{ pattern: "an old one" }]);
    // One name ends as the other: they must not be taken for each other.
    h.scheduled["backup"]!.set("backup:gone", []).set("gamebackup:1", []);
    h.scheduled["game-backup"]!.set("gamebackup:gone", []);
    await reconcile();
    expect(left()).toEqual({
      task: { ...TASKS, "other:1": [] },
      backup: { ...BACKUPS, "gamebackup:1": [] },
      "game-backup": GAME_BACKUPS,
    });
  });

  it("does not depend on the others", async () => {
    h.away = "task";
    await reconcile();
    expect(left()).toEqual({ backup: BACKUPS, "game-backup": GAME_BACKUPS });
  });
});
