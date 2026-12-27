import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { auditLogs, instanceSettings, users } from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `settings.modKeys.*` promises its clients, checked through the real
 * appRouter on a real database. Written against the router as it was before it
 * joined this module.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  return { db: undefined as any, asked: [] as unknown[][], fail: null as unknown };
});

vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/lib/redis", () => ({
  redis: {},
  refreshTokenStore: {},
  deployQueue: {},
  composeDeployQueue: {},
  backupQueue: {},
  gameBackupQueue: {},
  taskQueue: {},
  isRateLimited: vi.fn(async () => false),
}));
vi.mock("../../../src/modules/game-servers/infrastructure/catalogues/mod-sources/index", async (orig) => ({
  ...(await orig<typeof import("../../../src/modules/game-servers/infrastructure/catalogues/mod-sources/index")>()),
  validateModKey: async (...args: unknown[]) => {
    h.asked.push(args);
    if (h.fail) throw h.fail;
  },
}));

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;
let ModSourceError: typeof import("../../../src/modules/game-servers/infrastructure/catalogues/mod-sources/index").ModSourceError;
let forget: () => void;
let admin: UserT;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  ({ appRouter } = await import("../../../src/routers/index"));
  ({ ModSourceError } = await import("../../../src/modules/game-servers/infrastructure/catalogues/mod-sources/index"));
  ({ clearSettingsCache: forget } = await import("../../../src/modules/game-servers/infrastructure/runtime/instance-settings"));
  [admin] = (await db
    .insert(users)
    .values({ email: "a@example.com", password: "x", role: "admin" })
    .returning()) as [UserT];
}, 60_000);
afterAll(() => close?.());
beforeEach(async () => {
  await db.delete(instanceSettings);
  await db.delete(auditLogs);
  forget();
  h.asked = [];
  h.fail = null;
});

const as = (role: string) =>
  appRouter.createCaller({ db, user: { ...admin, role }, ip: "", apiToken: null }).settings.modKeys;
const outcome = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (err) => `${err.code}: ${err.message}`,
  );
const KEY = { key: "curseforge_api_key" as const, value: "key-1234567890" };
const NONE = { configured: false, last4: null };

it("is for admins", async () => {
  expect(await outcome(as("operator").status())).toMatch(/^FORBIDDEN/);
  expect(await outcome(as("operator").set(KEY))).toMatch(/^FORBIDDEN/);
  expect(h.asked).toEqual([]);
});

it("stores a key sealed once its provider takes it, and shows only its end", async () => {
  expect(await as("admin").status()).toEqual({
    curseforge_api_key: NONE,
    steam_web_api_key: NONE,
  });
  const stored = { configured: true, last4: "7890" };
  expect(await as("admin").set(KEY)).toEqual(stored);
  expect(h.asked).toEqual([[KEY.key, KEY.value]]);
  expect(await as("admin").status()).toEqual({
    curseforge_api_key: stored,
    steam_web_api_key: NONE,
  });
  const [row] = await db.select().from(instanceSettings);
  expect(row).toMatchObject({ key: KEY.key, updatedBy: admin.id });
  const [entry] = await db.select().from(auditLogs);
  expect(entry).toMatchObject({
    action: "settings.update",
    resourceType: "settings",
    resourceName: KEY.key,
    metadata: { cleared: false },
  });
  expect(JSON.stringify([row, entry])).not.toContain(KEY.value);
});

it("forgets one without asking anybody", async () => {
  await as("admin").set(KEY);
  h.asked = [];
  expect(await as("admin").set({ ...KEY, value: null })).toEqual(NONE);
  expect(h.asked).toEqual([]);
  expect(await db.select().from(instanceSettings)).toEqual([]);
});

it("stores nothing its provider refuses", async () => {
  h.fail = new ModSourceError("UNAUTHORIZED", "401");
  expect(await outcome(as("admin").set(KEY))).toBe("BAD_REQUEST: The provider rejected this key");
  h.fail = new ModSourceError("UNAVAILABLE", "CurseForge is down");
  expect(await outcome(as("admin").set(KEY))).toBe("BAD_REQUEST: CurseForge is down");
  expect(await db.select().from(instanceSettings)).toEqual([]);
  expect(await db.select().from(auditLogs)).toEqual([]);
});
