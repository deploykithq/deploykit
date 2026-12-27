import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  auditLogs,
  notificationChannels,
  projectMembers,
  projects,
  users,
} from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `notification.*` promises its clients, checked through the real
 * appRouter on a real database. Written against the router as it was before
 * the module existed, so it knows nothing of its layers.
 */

const h = vi.hoisted(() => ({ db: undefined as any, sent: [] as unknown[][] }));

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
vi.mock("../../../src/modules/notifications/infrastructure/runtime/notifier", () => ({
  fireNotification: vi.fn(),
  notify: vi.fn(),
  sendTestNotification: async (...args: unknown[]) => {
    h.sent.push(args);
    return { success: false, error: "HTTP 500" };
  },
}));

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;

const MISSING = "00000000-0000-4000-8000-000000000000";
/** Global role, then project role. */
const PEOPLE = {
  viewerOutside: ["viewer", null],
  operatorOutside: ["operator", null],
  viewerAsOperator: ["viewer", "operator"],
  operatorAsViewer: ["operator", "viewer"],
  operatorAsOperator: ["operator", "operator"],
  admin: ["admin", null],
} as const;
type Person = keyof typeof PEOPLE;
const people = {} as Record<Person, UserT>;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  ({ appRouter } = await import("../../../src/routers/index"));
  for (const [name, [role]] of Object.entries(PEOPLE)) {
    const [user] = await db
      .insert(users)
      .values({ email: `${name}@example.com`, password: "x", role })
      .returning();
    people[name as Person] = user!;
  }
}, 60_000);
afterAll(() => close?.());

let projectId: string;
let ofProject: string;
let ofInstance: string;

const as = (who: Person | "anonymous") =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: null,
  }).notification;
type Caller = ReturnType<typeof as>;
const outcome = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (err) => `${err.code}: ${err.message}`,
  );
const lastAudit = async () =>
  (await db.select().from(auditLogs).orderBy(asc(auditLogs.createdAt))).at(-1);
const row = (id: string) =>
  db.query.notificationChannels.findFirst({ where: eq(notificationChannels.id, id) });

const CONFIG = { webhookUrl: "https://discord.com/api/webhooks/1" };

beforeEach(async () => {
  await db.delete(projects);
  await db.delete(notificationChannels);
  await db.delete(auditLogs);
  h.sent = [];
  projectId = (await db.insert(projects).values({ name: "p" }).returning())[0]!.id;
  for (const [name, [, role]] of Object.entries(PEOPLE)) {
    if (role) {
      await db
        .insert(projectMembers)
        .values({ projectId, userId: people[name as Person].id, role });
    }
  }
  const add = async (values: { projectId: string | null; name: string }) =>
    (
      await db
        .insert(notificationChannels)
        .values({ ...values, type: "discord", config: CONFIG })
        .returning()
    )[0]!.id;
  ofProject = await add({ projectId, name: "project" });
  ofInstance = await add({ projectId: null, name: "instance" });
});

describe("who may do what", () => {
  const input = {
    name: "n",
    type: "slack" as const,
    config: CONFIG,
    events: ["deploy.failed"],
  };
  const reads: Record<string, (c: Caller, id: string, project: string | null) => Promise<unknown>> =
    {
      list: (c, _, project) => c.list({ projectId: project ?? undefined }),
      byId: (c, id) => c.byId({ id }),
    };
  const writes: typeof reads = {
    create: (c, _, project) => c.create({ ...input, projectId: project }),
    update: (c, id) => c.update({ id, name: "m" }),
    toggle: (c, id) => c.toggle({ id }),
    delete: (c, id) => c.delete({ id }),
  };
  const everyone = Object.keys(PEOPLE) as Person[];

  describe.each(Object.keys({ ...reads, ...writes }))("%s", (name) => {
    const call = { ...reads, ...writes }[name]!;

    it("takes a session", async () => {
      expect(await outcome(call(as("anonymous"), ofProject, projectId))).toMatch(/^UNAUTHORIZED/);
    });

    it.each(everyone)("%s", async (who) => {
      const [globalRole, projectRole] = PEOPLE[who];
      const operates = globalRole !== "viewer";
      const inProject = globalRole === "admin" || projectRole === "operator";
      const needsGlobal = name in writes;

      const project = await outcome(call(as(who), ofProject, projectId));
      if (inProject && (operates || !needsGlobal)) expect(project).toBe("ok");
      else expect(project).toMatch(/^FORBIDDEN: Operator access required/);

      const instance = await outcome(call(as(who), ofInstance, null));
      expect(instance).toBe(operates ? "ok" : "FORBIDDEN: Operator access required");
      if (project !== "ok" && instance !== "ok") {
        expect(await db.select().from(auditLogs)).toEqual([]);
        expect((await row(ofProject))!.name).toBe("project");
      }
    });
  });

  it("test takes an operator, availableEvents anyone", async () => {
    const test = (c: Caller) => c.test({ type: "discord", config: CONFIG });
    expect(await outcome(test(as("viewerAsOperator")))).toMatch(/^FORBIDDEN/);
    expect(await outcome(test(as("operatorOutside")))).toBe("ok");
    expect(await outcome(as("viewerOutside").availableEvents())).toBe("ok");
    expect(await outcome(as("anonymous").availableEvents())).toMatch(/^UNAUTHORIZED/);
  });
});

const operator = () => as("operatorAsOperator");

it("lists the project's channels or the instance's, newest first", async () => {
  const later = await operator().create({
    projectId,
    name: "later",
    type: "webhook",
    config: { url: "https://example.com" },
    events: ["deploy.failed"],
  });
  await db
    .update(notificationChannels)
    .set({ createdAt: new Date(Date.now() + 60_000) })
    .where(eq(notificationChannels.id, later.id));
  expect(await operator().list({ projectId })).toEqual([await row(later.id), await row(ofProject)]);
  expect(await operator().list({})).toEqual([await row(ofInstance)]);
  expect(await operator().byId({ id: ofProject })).toEqual(await row(ofProject));
});

it("creates one", async () => {
  const created = await operator().create({
    name: "n",
    type: "telegram",
    config: { botToken: "t", chatId: "1" },
    events: ["task.failed", "alert.fired"],
  });
  expect(created).toEqual(await row(created.id));
  expect(created).toEqual({
    id: expect.any(String),
    projectId: null,
    name: "n",
    type: "telegram",
    config: { botToken: "t", chatId: "1" },
    events: ["task.failed", "alert.fired"],
    enabled: true,
    createdAt: expect.any(Date),
    updatedAt: expect.any(Date),
  });
  expect(await lastAudit()).toMatchObject({
    action: "notification.create",
    resourceType: "notification_channel",
    resourceId: created.id,
    resourceName: "n",
    metadata: { type: "telegram", events: ["task.failed", "alert.fired"] },
  });
});

it("never takes a URL inside the network, nor an unknown event", async () => {
  const base = { name: "n", type: "webhook" as const, events: ["deploy.failed"] };
  for (const url of ["http://localhost:3000", "http://169.254.169.254/x", "ftp://example.com"]) {
    const config = { url };
    expect(await outcome(operator().create({ ...base, config }))).toMatch(/must be a public/);
    expect(await outcome(operator().update({ id: ofProject, config }))).toMatch(/must be a public/);
    expect(await outcome(operator().test({ type: "webhook", config }))).toMatch(/must be a public/);
  }
  expect(h.sent).toEqual([]);
  const config = { url: "https://example.com" };
  expect(await outcome(operator().create({ ...base, config, events: ["x"] }))).toMatch(
    /^BAD_REQUEST/,
  );
  expect(await outcome(operator().create({ ...base, config, events: [] }))).toMatch(/^BAD_REQUEST/);
});

it("updates what it is given", async () => {
  const before = await row(ofProject);
  const updated = await operator().update({ id: ofProject, events: ["app.error"] });
  expect(updated).toEqual(await row(ofProject));
  expect(updated).toEqual({ ...before, events: ["app.error"], updatedAt: expect.any(Date) });
  expect(await lastAudit()).toMatchObject({
    action: "notification.update",
    resourceId: ofProject,
    resourceName: "project",
  });
});

it("toggles one, without auditing", async () => {
  expect((await operator().toggle({ id: ofProject })).enabled).toBe(false);
  expect((await operator().toggle({ id: ofProject })).enabled).toBe(true);
  expect(await lastAudit()).toBeUndefined();
});

it("deletes one", async () => {
  expect(await operator().delete({ id: ofProject })).toEqual({ success: true });
  expect(await row(ofProject)).toBeUndefined();
  expect(await lastAudit()).toMatchObject({
    action: "notification.delete",
    resourceType: "notification_channel",
    resourceId: ofProject,
    resourceName: "project",
  });
  expect(await operator().delete({ id: MISSING })).toEqual({ success: true });
});

it("says which are missing", async () => {
  const missing = { id: MISSING };
  for (const call of [
    operator().byId(missing),
    operator().update({ ...missing, name: "x" }),
    operator().toggle(missing),
  ]) {
    expect(await outcome(call)).toMatch(/hannel not found$/);
  }
});

it("sends a test without storing anything", async () => {
  expect(await operator().test({ type: "discord", config: CONFIG })).toEqual({
    success: false,
    error: "HTTP 500",
  });
  expect(h.sent).toEqual([["discord", CONFIG]]);
});

it("names the events", async () => {
  const events = await as("viewerOutside").availableEvents();
  expect(events).toHaveLength(9);
  expect(events[0]).toEqual({ value: "deploy.success", label: "Deploy → Success" });
});
