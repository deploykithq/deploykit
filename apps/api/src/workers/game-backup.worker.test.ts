import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { gameServers, projects } from "../db/schema/index";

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

it("releases servers whose job is gone, and only those", async () => {
  const { releaseAbandoned } = await import("./game-backup.worker");
  const [project] = await db.insert(projects).values({ name: "p" }).returning();
  const add = async (name: string, status: string) => {
    const [server] = await db
      .insert(gameServers)
      .values({
        projectId: project!.id,
        name,
        gameId: "g",
        gameName: "G",
        specVersion: "1",
        spec: {} as any,
        image: "i",
        memoryMb: 1024,
        status,
      })
      .returning();
    return server!.id;
  };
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
