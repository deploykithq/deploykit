import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { gameServerBackups, gameServers, projects } from "../db/schema/index";

import type { DB } from "../db/index";

const h = vi.hoisted(() => ({ db: undefined as any, jobs: [] as unknown[] }));

vi.mock("../db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../lib/redis", () => ({
  redis: {},
  gameBackupQueue: { getJobs: async () => h.jobs },
}));

let db: DB;
let close: () => Promise<void>;

beforeAll(async () => {
  const { createTestDb } = await import("../test/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
}, 60_000);
afterAll(() => close?.());

let projectId: string;

beforeEach(async () => {
  await db.delete(projects);
  projectId = (await db.insert(projects).values({ name: "p" }).returning())[0]!.id;
});

const add = async (name: string, status: string, backupRetention = 7) => {
  const [server] = await db
    .insert(gameServers)
    .values({
      projectId,
      name,
      gameId: "g",
      gameName: "G",
      specVersion: "1",
      spec: {} as any,
      image: "i",
      memoryMb: 1024,
      status,
      backupRetention,
    })
    .returning();
  return server!.id;
};

it("keeps the backup being restored, whatever the retention", async () => {
  const { applyRetention } = await import("./game-backup.worker");
  const id = await add("mc", "running", 1);
  // As it was read before the restore was asked for.
  const row = (await db.query.gameServers.findFirst({ where: eq(gameServers.id, id) }))!;
  await db.insert(gameServerBackups).values(
    ["old", "safety"].map((filename, i) => ({
      gameServerId: id,
      filename,
      status: "success",
      trigger: "manual",
      startedAt: new Date(2026, 0, 1 + i),
    })),
  );
  const kept = async () => (await db.query.gameServerBackups.findMany()).map((b) => b.filename);

  await db.update(gameServers).set({ status: "restoring" });
  await applyRetention(row);
  expect(await kept()).toEqual(["old", "safety"]);

  await db.update(gameServers).set({ status: "running" });
  await applyRetention(row);
  expect(await kept()).toEqual(["safety"]);
});

it("releases servers whose job is gone, and only those", async () => {
  const { releaseAbandoned } = await import("./game-backup.worker");
  const queued = await add("queued", "restoring");
  const onlyBackup = await add("only-backup", "restoring");
  const lost = await add("lost", "regenerating");
  const building = await add("building", "provisioning");
  h.jobs = [
    { name: "restore", data: { gameServerId: queued } },
    { name: "backup", data: { gameServerId: onlyBackup } },
  ];

  await releaseAbandoned();

  const status = async (id: string) =>
    (await db.query.gameServers.findFirst({ where: eq(gameServers.id, id) }))!;
  expect((await status(queued)).status).toBe("restoring");
  expect((await status(building)).status).toBe("provisioning");
  expect(await status(onlyBackup)).toMatchObject({
    status: "error",
    statusMessage: "Restoring the backup was interrupted; the world may be incomplete",
  });
  expect((await status(lost)).status).toBe("error");
});
