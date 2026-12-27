import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { databases, projects } from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";

/**
 * What happens to a job of the `backup` queue: the real worker on a real
 * database, with BullMQ, the backups' files and notifications faked. Written
 * against the worker as it was before it joined this module; only the path it
 * is imported from has changed since.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  return {
    db: undefined as any,
    process: undefined as unknown as (job: any) => Promise<void>,
    failed: undefined as undefined | ((job: any, err: Error) => unknown),
    options: undefined as any,
    calls: [] as unknown[][],
    fail: {} as Record<string, Error>,
  };
});
const did = (what: string, ...args: unknown[]) => {
  h.calls.push([what, ...args]);
  if (h.fail[what]) throw h.fail[what];
};

vi.mock("bullmq", async (orig) => ({
  ...(await orig<typeof import("bullmq")>()),
  Worker: class {
    constructor(queue: string, processor: any, options: any) {
      h.process = processor;
      h.options = { queue, ...options };
    }
    on(event: string, listener: any) {
      if (event === "failed") h.failed = listener;
    }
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
  createQueue: () => ({}),
}));
vi.mock("../../../src/modules/notifications/infrastructure/runtime/notifier", () => ({
  fireNotification: async (event: unknown) => {
    did("notify", event);
    throw new Error("nobody listens");
  },
}));
vi.mock("../../../src/modules/databases/infrastructure/runtime/local-backup-files", () => ({
  LocalBackupFiles: class {
    create = async (database: any) => did("create", database.name);
    prune = async (database: any) => did("prune", database.name);
  },
}));

let db: DB;
let close: () => Promise<void>;
let projectId: string;
let databaseId: string;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  const { startBackupWorker } = await import("../../../src/modules/databases/databases.module");
  startBackupWorker();
}, 60_000);
afterAll(() => close?.());

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  await db.delete(projects);
  projectId = (await db.insert(projects).values({ name: "p" }).returning())[0]!.id;
  databaseId = (
    await db
      .insert(databases)
      .values({ projectId, name: "main", type: "postgresql", internalPort: 5432 })
      .returning()
  )[0]!.id;
  h.calls = [];
  h.fail = {};
});

/** As BullMQ does it: a job that rejects is then reported as failed. */
const run = async (id = databaseId) => {
  const job = { id: "1", data: { databaseId: id } };
  try {
    await h.process(job);
    return "ok";
  } catch (err) {
    await h.failed?.(job, err as Error);
    return (err as Error).message;
  }
};
const meta = () => ({ databaseId, databaseName: "main" });

it("makes one backup at a time", () => {
  expect(h.options).toMatchObject({ queue: "backup", concurrency: 1 });
});

it("makes it, deletes the old ones and tells the project", async () => {
  expect(await run()).toBe("ok");
  expect(h.calls).toEqual([
    ["create", "main"],
    ["prune", "main"],
    [
      "notify",
      {
        event: "backup.completed",
        projectId,
        title: "Backup completed: main",
        message: 'Database backup for "main" (postgresql) completed successfully.',
        meta: meta(),
      },
    ],
  ]);
});

it("deletes nothing if it could not make one, and says why", async () => {
  h.fail = { create: new Error("no space") };
  expect(await run()).toBe("no space");
  await vi.waitFor(() => expect(h.calls).toHaveLength(2));
  expect(h.calls).toEqual([
    ["create", "main"],
    [
      "notify",
      {
        event: "backup.failed",
        projectId,
        title: "Backup failed: main",
        message: 'Database backup for "main" failed: no space',
        meta: { ...meta(), error: "no space" },
      },
    ],
  ]);
});

it("fails for a database that is gone, and tells nobody", async () => {
  expect(await run("00000000-0000-4000-8000-000000000000")).toBe("Database not found");
  expect(h.calls).toEqual([]);
});
