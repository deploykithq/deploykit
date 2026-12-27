import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  alertEvents,
  alertRules,
  applications,
  auditLogs,
  composeServices,
  containerLogs,
  databases,
  deployments,
  metricSamples,
  projectMembers,
  projects,
  servers,
  users,
} from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `metrics.*`, `logs.*`, `status.*`, `dashboard.*` and `audit.*` promise
 * their clients, checked through the real appRouter on a real database.
 * Written against the routers as they were before the module existed, so it
 * knows nothing of its layers.
 */

const h = vi.hoisted(() => ({ db: undefined as any, ring: {} as Record<string, unknown[]> }));

vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/lib/redis", () => ({
  redis: {
    lrange: async (key: string) => (h.ring[key] ?? []).map((sample) => JSON.stringify(sample)),
  },
  refreshTokenStore: {},
  deployQueue: {},
  composeDeployQueue: {},
  backupQueue: {},
  gameBackupQueue: {},
  taskQueue: {},
  isRateLimited: vi.fn(async () => false),
}));

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;

const MISSING = "00000000-0000-4000-8000-000000000000";
const HOUR = 3_600_000;
const PEOPLE = {
  outsider: ["operator", null],
  viewer: ["viewer", "viewer"],
  operator: ["operator", "operator"],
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
let foreignProjectId: string;
let appId: string;
let foreignAppId: string;

const as = (who: Person | "anonymous") =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: null,
  });
type Caller = ReturnType<typeof as>;
const outcome = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (err) => `${err.code}: ${err.message}`,
  );

beforeEach(async () => {
  for (const table of [projects, servers, auditLogs, alertRules, metricSamples, containerLogs]) {
    await db.delete(table);
  }
  h.ring = {};
  const seed = async (name: string) => {
    const [project] = await db.insert(projects).values({ name }).returning();
    const [app] = await db
      .insert(applications)
      .values({ projectId: project!.id, name: `${name}-app`, status: "running" } as any)
      .returning();
    return [project!.id, app!.id] as const;
  };
  [projectId, appId] = await seed("mine");
  [foreignProjectId, foreignAppId] = await seed("foreign");
  for (const [name, [, role]] of Object.entries(PEOPLE)) {
    if (role) {
      await db
        .insert(projectMembers)
        .values({ projectId, userId: people[name as Person].id, role });
    }
  }
});

describe("who may do what", () => {
  const rule = () => ({
    serviceType: "application" as const,
    serviceId: appId,
    metric: "cpu" as const,
    operator: "gt" as const,
    threshold: 1,
    channel: "ui" as const,
  });
  const ANYONE = ["outsider", "viewer", "operator", "admin"];
  const MEMBERS = ["viewer", "operator", "admin"];
  const calls: Record<string, [string[], (c: Caller) => Promise<unknown>]> = {
    "metrics.history": [MEMBERS, (c) => c.metrics.history({ serviceId: appId })],
    "metrics.timeseries": [MEMBERS, (c) => c.metrics.timeseries({ serviceId: appId })],
    "logs.search": [MEMBERS, (c) => c.logs.search({ serviceId: appId })],
    "dashboard.summary": [ANYONE, (c) => c.dashboard.summary()],
    "audit.list": [["admin"], (c) => c.audit.list({})],
    "audit.stats": [["admin"], (c) => c.audit.stats()],
    "metrics.alertStats": [ANYONE, (c) => c.metrics.alertStats()],
    "metrics.createRule": [["operator", "admin"], (c) => c.metrics.createRule(rule())],
    "metrics.deleteRule": [["admin"], (c) => c.metrics.deleteRule({ id: MISSING })],
  };
  it.each(Object.keys(calls))("%s", async (name) => {
    const [allowed, call] = calls[name]!;
    expect(await outcome(call(as("anonymous")))).toMatch(/^UNAUTHORIZED/);
    for (const who of ANYONE as Person[]) {
      const result = await outcome(call(as(who)));
      if (allowed.includes(who)) expect([who, result]).toEqual([who, "ok"]);
      else expect([who, result]).toEqual([who, expect.stringMatching(/^(FORBIDDEN|NOT_FOUND)/)]);
    }
  });

  it("does not tell a foreign service from a missing one", async () => {
    for (const serviceId of [foreignAppId, MISSING]) {
      const c = as("operator");
      expect(await outcome(c.metrics.history({ serviceId }))).toBe("NOT_FOUND: Service not found");
      expect(await outcome(c.metrics.timeseries({ serviceId }))).toBe(
        "NOT_FOUND: Service not found",
      );
      expect(await outcome(c.logs.search({ serviceId }))).toMatch(/: Service not found$/);
    }
  });
});

describe("metrics", () => {
  const live = (ts: number, extra = {}) => ({
    ts,
    cpu: 1,
    memPercent: 2,
    memUsed: 3,
    memTotal: 4,
    netRx: 5,
    netTx: 6,
    diskUsed: 7,
    ...extra,
  });
  const sample = (bucket: Date, resolution: "1m" | "1h", serviceId = appId) => ({
    serviceId,
    serviceType: "application",
    resolution,
    bucket,
    cpuAvg: 10,
    cpuMax: 20,
    memAvg: 30,
    memMax: 40,
    memUsed: 50,
    diskUsed: 60,
    netRx: 70,
    netTx: 80,
    samples: 2,
  });
  const point = (ts: Date) => ({
    ts: ts.getTime(),
    cpu: 10,
    cpuMax: 20,
    mem: 30,
    memMax: 40,
    memUsed: 50,
    disk: 60,
    netRx: 70,
    netTx: 80,
  });

  it("history is the live ring", async () => {
    h.ring[`metrics:ring:${appId}`] = [live(1), live(2)];
    expect(await as("viewer").metrics.history({ serviceId: appId })).toEqual([live(1), live(2)]);
  });

  it("timeseries joins what is stored with what is live", async () => {
    const [old, older] = [new Date(Date.now() - HOUR), new Date(Date.now() - 2 * HOUR)];
    await db
      .insert(metricSamples)
      .values([
        sample(old, "1m"),
        sample(older, "1m"),
        sample(new Date(Date.now() - 30 * HOUR), "1m"),
        sample(new Date(Date.now() - 3 * HOUR), "1h"),
        sample(old, "1m", foreignAppId),
      ]);
    const now = Date.now();
    h.ring[`metrics:ring:${appId}`] = [live(older.getTime()), live(now, { diskUsed: undefined })];
    const get = (range?: "1h" | "24h" | "7d") =>
      as("viewer").metrics.timeseries({ serviceId: appId, range });
    expect(await get()).toEqual({
      resolution: "1m",
      range: "24h",
      points: [
        point(older),
        point(old),
        {
          ts: now,
          cpu: 1,
          cpuMax: 1,
          mem: 2,
          memMax: 2,
          memUsed: 3,
          disk: 0,
          netRx: 5,
          netTx: 6,
        },
      ],
    });
    const week = await get("7d");
    expect(week).toMatchObject({ resolution: "1h", range: "7d" });
    expect(week.points).toHaveLength(1);
  });
});

describe("alerts", () => {
  const addRule = async (serviceId: string, extra = {}) => {
    const [rule] = await db
      .insert(alertRules)
      .values({
        serviceType: "application",
        serviceId,
        metric: "cpu",
        operator: "gt",
        threshold: 80,
        channel: "ui",
        ...extra,
      })
      .returning();
    return rule!;
  };
  const addEvent = async (ruleId: string, serviceId: string, extra = {}) => {
    const [event] = await db
      .insert(alertEvents)
      .values({
        ruleId,
        serviceType: "application",
        serviceId,
        metric: "cpu",
        value: 90,
        message: "hot",
        ...extra,
      })
      .returning();
    return event!;
  };
  const at = (minute: number) => ({ createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)) });

  it("rules are made with their defaults", async () => {
    const rule = await as("operator").metrics.createRule({
      serviceType: "application",
      serviceId: appId,
      serviceName: "api",
      metric: "memory",
      operator: "lt",
      threshold: 5,
      channel: "webhook",
      channelConfig: { url: "https://example.com" },
    });
    expect(rule).toEqual(
      await db.query.alertRules.findFirst({ where: eq(alertRules.id, rule.id) }),
    );
    expect(rule).toEqual({
      id: expect.any(String),
      serviceType: "application",
      serviceId: appId,
      serviceName: "api",
      metric: "memory",
      operator: "lt",
      threshold: 5,
      channel: "webhook",
      channelConfig: { url: "https://example.com" },
      cooldownMinutes: 15,
      enabled: true,
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
  });

  it("are only shown to the project they are about", async () => {
    const url = { channelConfig: { url: "https://hooks.example.com/secret" } };
    const mine = await addRule(appId, url);
    const foreign = await addRule(foreignAppId, url);
    const orphan = await addRule(MISSING);
    await addEvent(mine.id, appId);
    await addEvent(foreign.id, foreignAppId);
    const seen = async (who: Person) => {
      const { listRules, recentEvents, alertStats } = as(who).metrics;
      return [
        (await listRules()).length,
        (await listRules({ serviceId: foreignAppId })).length,
        (await recentEvents()).length,
        (await recentEvents({ serviceId: foreignAppId })).length,
        Object.values(await alertStats()).join(),
      ];
    };
    expect(await seen("admin")).toEqual([3, 1, 2, 1, "2,2,3"]);
    expect(await seen("operator")).toEqual([1, 0, 1, 0, "1,1,1"]);
    expect(await seen("viewer")).toEqual([1, 0, 1, 0, "1,1,1"]);
    expect(await seen("outsider")).toEqual([0, 0, 0, 0, "0,0,0"]);

    // Where they are sent may be a secret.
    expect((await as("operator").metrics.listRules())[0]).toEqual(mine);
    expect((await as("viewer").metrics.listRules())[0]).toEqual({ ...mine, channelConfig: null });

    const disable = (who: Person, id: string) =>
      outcome(as(who).metrics.updateRule({ id, enabled: false }));
    for (const id of [foreign.id, orphan.id, MISSING]) {
      expect(await disable("operator", id)).toBe("NOT_FOUND: Alert rule not found");
    }
    expect(await disable("outsider", mine.id)).toBe("NOT_FOUND: Alert rule not found");
    expect(await disable("operator", mine.id)).toBe("ok");
    expect(await disable("admin", orphan.id)).toBe("ok");
    const create = (serviceId: string) =>
      outcome(
        as("operator").metrics.createRule({
          serviceType: "application",
          serviceId,
          metric: "cpu",
          operator: "gt",
          threshold: 1,
          channel: "ui",
        }),
      );
    expect(await create(foreignAppId)).toBe("NOT_FOUND: Service not found");
    expect(await create(MISSING)).toBe("NOT_FOUND: Service not found");
    await db
      .update(projectMembers)
      .set({ role: "viewer" })
      .where(eq(projectMembers.userId, people.operator.id));
    expect(await create(appId)).toMatch(/^FORBIDDEN/);
    expect(await disable("operator", mine.id)).toMatch(/^FORBIDDEN/);
  });

  it("rules are listed, changed and deleted", async () => {
    const old = await addRule(appId, at(1));
    const recent = await addRule(appId, { ...at(2), serviceType: "database" });
    const ids = async (input?: object) =>
      (await as("operator").metrics.listRules(input)).map((r) => r.id);
    expect(await ids()).toEqual([recent.id, old.id]);
    expect(await ids({ serviceId: appId, serviceType: "application" })).toEqual([old.id]);
    expect(await ids({ serviceId: MISSING })).toEqual([]);

    const updated = await as("operator").metrics.updateRule({ id: old.id, enabled: false });
    expect(updated).toEqual({ ...old, enabled: false, updatedAt: expect.any(Date) });
    expect(await as("admin").metrics.deleteRule({ id: old.id })).toEqual({ success: true });
    expect(await ids()).toEqual([recent.id]);
    expect(await as("admin").metrics.deleteRule({ id: old.id })).toEqual({ success: true });
  });

  it("events are listed newest first, and counted", async () => {
    const rule = await addRule(appId);
    await addRule(appId, { enabled: false });
    const old = await addEvent(rule.id, appId, at(1));
    const closed = await addEvent(rule.id, appId, { ...at(2), resolvedAt: new Date() });
    const recent = await addEvent(rule.id, appId, at(3));
    const { recentEvents, alertStats } = as("operator").metrics;
    expect(await recentEvents()).toEqual([recent, closed, old]);
    expect(await recentEvents({ onlyOpen: true })).toEqual([recent, old]);
    expect(await recentEvents({ serviceId: appId, limit: 1 })).toEqual([recent]);
    expect(await recentEvents({ serviceId: MISSING })).toEqual([]);
    expect(await alertStats()).toEqual({ openAlerts: 2, totalEvents: 3, activeRules: 1 });
  });

  it("a running application with an open one is degraded", async () => {
    await db
      .update(projects)
      .set({ statusPageEnabled: true, statusPageSlug: "mine", statusPageTitle: "Status" })
      .where(eq(projects.id, projectId));
    await db.update(applications).set({ statusPageVisible: true });
    await db.insert(applications).values({ projectId, name: "a-hidden", status: "running" } as any);
    const page = () => as("anonymous").status.getPublic({ slug: "mine" });
    const uptime = { "24h": null, "7d": null, "90d": null };
    expect(await page()).toEqual({
      title: "Status",
      overall: "operational",
      services: [{ name: "mine-app", status: "operational", uptime }],
      updatedAt: expect.any(Number),
    });
    const rule = await addRule(appId);
    const event = await addEvent(rule.id, appId);
    expect(await page()).toMatchObject({ overall: "degraded" });
    await db.update(alertEvents).set({ resolvedAt: new Date() });
    expect(event.resolvedAt).toBeNull();
    expect(await page()).toMatchObject({ overall: "operational" });
    await db.update(applications).set({ status: "stopped" });
    expect(await page()).toMatchObject({ overall: "down", services: [{ status: "down" }] });
  });
});

describe("the status page", () => {
  it("is only there if the project wants it", async () => {
    const page = () => outcome(as("anonymous").status.getPublic({ slug: "mine" }));
    expect(await page()).toBe("NOT_FOUND: Status page not found");
    await db.update(projects).set({ statusPageSlug: "mine" }).where(eq(projects.id, projectId));
    expect(await page()).toBe("NOT_FOUND: Status page not found");
    await db.update(projects).set({ statusPageEnabled: true });
    expect(await page()).toBe("ok");
    const { title, services } = await as("anonymous").status.getPublic({ slug: "mine" });
    expect([title, services]).toEqual(["mine", []]);
  });
});

describe("logs", () => {
  it("are searched a page at a time", async () => {
    const line = (i: number, extra = {}) => ({
      serviceId: appId,
      serviceType: "application",
      containerId: "c",
      stream: "stdout",
      level: "info",
      message: `line ${i}`,
      timestamp: new Date(Date.UTC(2026, 0, 1, 0, i)),
      ...extra,
    });
    await db
      .insert(containerLogs)
      .values([
        ...Array.from({ length: 101 }, (_, i) => line(i)),
        line(200, { level: "error", message: "Kaboom" }),
        line(300, { serviceId: foreignAppId }),
      ]);
    const search = (input: object = {}) => as("viewer").logs.search({ serviceId: appId, ...input });
    const first = await search();
    expect(first).toMatchObject({ total: 102, page: 1, pageSize: 100, totalPages: 2 });
    expect(first.entries).toHaveLength(100);
    expect(first.entries[0]).toEqual({
      ...line(200, { level: "error", message: "Kaboom" }),
      id: expect.any(String),
      createdAt: expect.any(Date),
    });
    expect((await search({ page: 2 })).entries.map((e) => e.message)).toEqual(["line 1", "line 0"]);
    expect((await search({ query: "kaBOOM" })).total).toBe(1);
    expect((await search({ level: "error" })).total).toBe(1);
    const range = { from: "2026-01-01T00:01:00Z", to: "2026-01-01T00:03:00Z" };
    expect((await search(range)).total).toBe(3);
    expect(await search({ query: "nothing" })).toMatchObject({ total: 0, totalPages: 1 });
  });
});

describe("the audit log", () => {
  it("is filtered a page at a time", async () => {
    const entry = (i: number, extra = {}) => ({
      action: "application.update",
      userEmail: "a@example.com",
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
      ...extra,
    });
    await db.insert(auditLogs).values([
      ...Array.from({ length: 51 }, (_, i) => entry(i)),
      entry(100, {
        action: "server.create",
        resourceType: "server",
        resourceName: "far",
        userId: people.admin.id,
      }),
    ]);
    const { list } = as("admin").audit;
    const first = await list({});
    expect(first).toMatchObject({ total: 52, page: 1, pageSize: 50, totalPages: 2 });
    expect(first.entries[0]).toMatchObject({ action: "server.create", resourceName: "far" });
    expect((await list({ page: 2 })).entries).toHaveLength(2);
    const total = async (input: object) => (await list(input)).total;
    expect(await total({ userId: people.admin.id })).toBe(1);
    expect(await total({ resourceType: "server" })).toBe(1);
    expect(await total({ action: "application" })).toBe(51);
    expect(await total({ search: "far" })).toBe(1);
    expect(await total({ search: "a@example" })).toBe(52);
    expect(await total({ from: "2026-01-01T00:49:00Z", to: "2026-01-01T00:50:00Z" })).toBe(2);
    expect(await list({ search: "nothing" })).toMatchObject({ total: 0, totalPages: 0 });
  });

  it("is summed up", async () => {
    const ago = (hours: number, action: string) => ({
      action,
      createdAt: new Date(Date.now() - hours * HOUR),
    });
    await db
      .insert(auditLogs)
      .values([
        ago(1, "application.deploy"),
        ago(48, "application.deploy_branch"),
        ago(48, "x"),
        ago(200, "application.deploy"),
      ]);
    expect(await as("admin").audit.stats()).toEqual({
      last24h: 1,
      last7d: 3,
      deployments7d: 2,
    });
  });
});

describe("the dashboard", () => {
  beforeEach(async () => {
    await db.insert(applications).values([
      { projectId, name: "b", status: "error" },
      { projectId, name: "c", status: "stopped" },
      { projectId, name: "d", status: "deploying" },
    ] as any);
    await db.insert(databases).values([
      { projectId, name: "x", type: "redis", internalPort: 1, status: "running" },
      { projectId: foreignProjectId, name: "y", type: "redis", internalPort: 1 },
    ]);
    await db.insert(servers).values({ name: "s", host: "h", status: "connected" });
    const [stack] = await db
      .insert(composeServices)
      .values({ projectId, name: "stack", composeFile: "x" })
      .returning();
    const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
    await db.insert(deployments).values([
      { applicationId: appId, createdAt: ago(1) },
      { applicationId: appId, createdAt: ago(48) },
      { applicationId: foreignAppId, createdAt: ago(2) },
      { composeServiceId: stack!.id, createdAt: ago(3) },
    ]);
    const [rule] = await db
      .insert(alertRules)
      .values({
        serviceType: "application",
        serviceId: appId,
        metric: "cpu",
        operator: "gt",
        threshold: 1,
        channel: "ui",
      })
      .returning();
    await db.insert(alertEvents).values({
      ruleId: rule!.id,
      serviceType: "application",
      serviceId: appId,
      metric: "cpu",
      value: 1,
      message: "m",
    });
    await db.insert(auditLogs).values({ action: "x", ip: "1.2.3.4", metadata: { a: 1 } });
  });

  it("shows admins everything", async () => {
    const summary = await as("admin").dashboard.summary();
    expect(summary.stats).toEqual({
      projects: 2,
      applications: 5,
      appsRunning: 2,
      appsError: 2,
      appsBuilding: 1,
      databases: 2,
      dbsRunning: 1,
      servers: 1,
      serversConnected: 1,
      openAlerts: 1,
      deploys24h: 3,
      deploys7d: 4,
    });
    expect(summary.projects).toHaveLength(2);
    expect(summary.recentDeploys.map((d) => d.application?.name ?? null)).toEqual([
      "mine-app",
      "foreign-app",
      null,
      "mine-app",
    ]);
    expect(Object.keys(summary.servers[0]!).sort()).toEqual([
      "dockerVersion",
      "host",
      "id",
      "isLocal",
      "lastHealthCheck",
      "name",
      "status",
      "totalCpu",
      "totalDisk",
      "totalMemory",
    ]);
    expect(summary.recentActivity).toEqual([
      {
        id: expect.any(String),
        userEmail: null,
        action: "x",
        resourceType: null,
        resourceName: null,
        createdAt: expect.any(Date),
      },
    ]);
  });

  it("shows others their projects, and nothing of the instance", async () => {
    const summary = await as("viewer").dashboard.summary();
    expect(summary.stats).toEqual({
      projects: 1,
      applications: 4,
      appsRunning: 1,
      appsError: 2,
      appsBuilding: 1,
      databases: 1,
      dbsRunning: 1,
      servers: 0,
      serversConnected: 0,
      openAlerts: 0,
      deploys24h: 1,
      deploys7d: 2,
    });
    expect(summary.projects.map((p) => p.name)).toEqual(["mine"]);
    expect(summary.recentDeploys).toHaveLength(2);
    expect([summary.servers, summary.recentActivity]).toEqual([[], []]);
    expect(Object.keys(summary.projects[0]!.applications[0]!).sort()).toEqual([
      "branch",
      "containerId",
      "id",
      "name",
      "status",
      "updatedAt",
    ]);
  });

  it("is empty for whoever has no project", async () => {
    const { stats, ...lists } = await as("outsider").dashboard.summary();
    expect(Object.values(stats).every((n) => n === 0)).toBe(true);
    expect(Object.keys(stats)).toHaveLength(12);
    expect(lists).toEqual({ projects: [], servers: [], recentDeploys: [], recentActivity: [] });
  });
});
