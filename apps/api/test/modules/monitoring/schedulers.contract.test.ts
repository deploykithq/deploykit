import { EventEmitter } from "node:events";
import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  alertEvents,
  alertRules,
  applications,
  auditLogs,
  composeServices,
  containerLogs,
  databases,
  gameServers,
  metricSamples,
  projects,
} from "@/db/schema/index";
import { captureTimers } from "@test/support/capture-timers";

import type { DB } from "@/db/index";
import type { CapturedTimer } from "@test/support/capture-timers";

/**
 * What metrics, disk, logs and cleanups do each time their timer goes off, on
 * a real database, with Docker, Redis, the socket and notifications faked.
 * Written against the schedulers as they were before they joined this module;
 * only the paths they are imported from have changed since. "The history" is
 * the exception: no row of it was ever stored, nor were its hours whole. So are
 * logs kept twice after a restart, and the disk of stacks and game servers.
 */

const h = vi.hoisted(() => ({
  db: undefined as any,
  redis: new Map<string, any>(),
  ttl: new Map<string, number>(),
  /** By container: what `docker stats` says, or why it cannot. */
  stats: {} as Record<string, unknown>,
  /** By stack. */
  containers: {} as Record<string, { Id: string; Names: string[]; State: string }[]>,
  df: {} as any,
  dfCalls: 0,
  streams: {} as Record<string, any>,
  logOptions: {} as Record<string, any>,
  sent: [] as unknown[][],
  notified: [] as any[],
}));

vi.mock("@/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("@/shared/infrastructure/redis/redis", () => {
  const list = (key: string): string[] => h.redis.get(key) ?? [];
  const ops: Record<string, (...args: any[]) => unknown> = {
    get: (key) => h.redis.get(key) ?? null,
    mget: (keys: string[]) => keys.map((key) => h.redis.get(key) ?? null),
    set: (key, value, ...options) => {
      if (options.includes("NX") && h.redis.has(key)) return null;
      h.redis.set(key, value);
      const ex = options.indexOf("EX");
      if (ex >= 0) h.ttl.set(key, options[ex + 1]);
      return "OK";
    },
    del: (key) => Number(h.redis.delete(key)),
    rpush: (key, value) => void h.redis.set(key, [...list(key), value]),
    ltrim: (key, from) => void h.redis.set(key, list(key).slice(from)),
    lrange: (key) => list(key),
    expire: (key, seconds) => void h.ttl.set(key, seconds),
  };
  const chain = () => {
    const results: [null, unknown][] = [];
    const self: any = { exec: async () => results };
    for (const [name, op] of Object.entries(ops)) {
      self[name] = (...args: unknown[]) => (results.push([null, op(...args)]), self);
    }
    return self;
  };
  const redis: any = { pipeline: chain, multi: chain };
  for (const [name, op] of Object.entries(ops)) redis[name] = async (...a: unknown[]) => op(...a);
  return { redis, isRateLimited: vi.fn() };
});
vi.mock("@/shared/infrastructure/docker/docker-daemon", () => ({
  docker: {
    getContainer: (id: string) => ({
      stats: async () => {
        const answer = h.stats[id];
        if (!answer) throw new Error(`No such container: ${id}`);
        if (answer instanceof Error) throw answer;
        return answer;
      },
      logs: async (options: any) => {
        h.logOptions[id] = options;
        const stream = Object.assign(new EventEmitter(), {
          destroy: () => void h.sent.push(["closed", id]),
        });
        h.sent.push(["opened", id]);
        return (h.streams[id] = stream);
      },
    }),
    listContainers: async ({ filters }: any) =>
      h.containers[filters.label[0].replace("deploykit.service=", "")] ?? [],
    df: async () => {
      h.dfCalls++;
      if (h.df instanceof Error) throw h.df;
      return h.df;
    },
  },
}));
vi.mock("@/shared/infrastructure/realtime/socket", () => ({
  getIO: () => ({
    to: (room: string) => ({ emit: (...args: unknown[]) => h.sent.push([room, ...args]) }),
  }),
  emitToViewers: async (...args: unknown[]) => void h.sent.push(args),
  emitContainerLog: (...args: unknown[]) => void h.sent.push(["log", ...args]),
}));
vi.mock("@/modules/notifications/infrastructure/runtime/notifier", () => ({
  notify: async (...args: unknown[]) => {
    h.notified.push(args);
    throw new Error("nobody listens");
  },
}));

const MB = 1024 * 1024;
/** A container's `docker stats`, using `cpu` percent of its two cores. */
const stats = (cpu: number, memory = 50 * MB, limit = 100 * MB, rx = 10, tx = 20) => ({
  cpu_stats: {
    cpu_usage: { total_usage: 1000 + cpu * 100 },
    system_cpu_usage: 30_000,
    online_cpus: 2,
  },
  precpu_stats: { cpu_usage: { total_usage: 1000 }, system_cpu_usage: 10_000 },
  memory_stats: { usage: memory + MB, limit, stats: { cache: MB } },
  networks: { eth0: { rx_bytes: rx, tx_bytes: tx }, eth1: { rx_bytes: 1, tx_bytes: 1 } },
});

let db: DB;
let close: () => Promise<void>;
let timers: Record<
  "metrics" | "rollup" | "disk" | "logs" | "logCleanup" | "audit",
  CapturedTimer[]
>;
let logs: {
  ensureLogStream: (id: string) => Promise<void>;
  isCollected: (id: string) => boolean;
};
const id = {} as Record<"app" | "database" | "stack" | "game" | "stopped", string>;

const MINUTE = 60_000;
const DAY = 86_400_000;
/** The start of an hour. */
const NOW = Date.UTC(2027, 0, 10, 12);

beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const { createTestDb } = await import("@test/support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  const monitoring = await import("@/modules/monitoring/monitoring.module");
  const start = {
    metrics: monitoring.startMetricsScheduler,
    rollup: monitoring.startMetricsRollupScheduler,
    disk: monitoring.startDiskScheduler,
    logs: monitoring.startLogCollector,
    logCleanup: monitoring.startLogCleanupScheduler,
    audit: monitoring.startAuditCleanupScheduler,
  };
  logs = await import("@/modules/monitoring/infrastructure/runtime/docker-log-streams");
  timers = Object.fromEntries(
    Object.entries(start).map(([name, fn]) => [name, captureTimers(fn)]),
  ) as typeof timers;
}, 60_000);
afterAll(() => close?.());

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const table of [projects, alertRules, metricSamples, containerLogs, auditLogs]) {
    await db.delete(table);
  }
  const [{ id: projectId } = { id: "" }] = await db
    .insert(projects)
    .values({ name: "p" })
    .returning();
  const common = { projectId, status: "running" };
  const add = async (table: any, values: object): Promise<string> =>
    (
      (await db
        .insert(table)
        .values({ ...common, ...values })
        .returning()) as any
    )[0].id;
  id.app = await add(applications, { name: "web", containerId: "c-app" });
  id.stopped = await add(applications, { name: "old", containerId: "c-old", status: "stopped" });
  await add(applications, { name: "new" });
  id.database = await add(databases, {
    name: "main",
    type: "postgresql",
    internalPort: 5432,
    containerId: "c-db",
  });
  id.stack = await add(composeServices, { name: "blog", composeFile: "services: {}" });
  id.game = await add(gameServers, {
    name: "mc",
    gameId: "x",
    gameName: "X",
    image: "x",
    specVersion: "1",
    memoryMb: 1024,
    spec: {},
    config: {},
    containerId: "c-game",
  });
  h.redis.clear();
  h.ttl.clear();
  Object.assign(h, { stats: {}, containers: {}, df: {}, dfCalls: 0, sent: [], notified: [] });
});

/** As when the interval goes off. */
const tick = async (what: keyof typeof timers) => {
  const timer = timers[what].filter(({ repeats }) => repeats).at(-1)!;
  await timer.run();
};
const live = (serviceId: string): any[] =>
  (h.redis.get(`metrics:ring:${serviceId}`) ?? []).map((raw: string) => JSON.parse(raw));

it("each goes off when it should", () => {
  const plan = Object.fromEntries(
    Object.entries(timers).map(([name, all]) => [
      name,
      all.map(({ ms, repeats }) => `${repeats ? "every" : "after"} ${ms / 1000}`),
    ]),
  );
  expect(plan).toEqual({
    metrics: ["after 5", "every 30"],
    rollup: ["after 35", "every 60"],
    disk: ["after 20", "every 300"],
    logs: ["every 2", "after 8", "every 15"],
    logCleanup: ["after 90", "every 21600"],
    audit: ["every 3600"],
  });
});

describe("metrics", () => {
  it("are taken of every running service, and shown live", async () => {
    h.stats = { "c-app": stats(10), "c-db": stats(20), "c-game": stats(30), "c-old": stats(99) };
    h.redis.set(`metrics:disk:${id.app}`, "777");
    await tick("metrics");

    const sample = {
      ts: expect.any(Number),
      cpu: 10,
      memPercent: 50,
      memUsed: 50 * MB,
      memTotal: 100 * MB,
      netRx: 11,
      netTx: 21,
      diskUsed: 777,
    };
    expect(live(id.app)).toEqual([sample]);
    expect(live(id.database)).toMatchObject([{ cpu: 20, diskUsed: 0 }]);
    expect(live(id.game)).toMatchObject([{ cpu: 30 }]);
    expect(live(id.stopped)).toEqual([]);
    expect(h.redis.get(`metrics:pending:${id.app}`)).toHaveLength(1);
    expect(h.ttl.get(`metrics:pending:${id.app}`)).toBe(300);
    expect(h.ttl.get(`metrics:ring:${id.app}`)).toBe(3600);
    expect(h.sent).toContainEqual([
      `metrics:${id.app}`,
      "metrics:update",
      { serviceId: id.app, serviceType: "application", serviceName: "web", ...sample },
    ]);
    expect(h.sent.map(([, , payload]: any) => payload.serviceType).sort()).toEqual([
      "application",
      "database",
      "game_server",
    ]);
  });

  it("of a stack are the sum of its running containers", async () => {
    h.containers[id.stack] = [
      { Id: "s1", Names: ["/web"], State: "running" },
      { Id: "s2", Names: ["/db"], State: "running" },
      { Id: "s3", Names: ["/job"], State: "exited" },
      { Id: "gone", Names: ["/new"], State: "running" },
    ];
    h.stats = { s1: stats(10.11), s2: stats(5.2, 10 * MB, 100 * MB), s3: stats(99) };
    await tick("metrics");
    expect(live(id.stack)).toMatchObject([
      { cpu: 15.31, memUsed: 60 * MB, memTotal: 200 * MB, memPercent: 30, netRx: 22, netTx: 42 },
    ]);
    expect(h.sent).toEqual([
      [
        `metrics:${id.stack}`,
        "metrics:update",
        expect.objectContaining({
          serviceType: "compose",
          containers: [
            { name: "db", cpu: 5.2, memUsed: 10 * MB, memPercent: 10 },
            { name: "web", cpu: 10.11, memUsed: 50 * MB, memPercent: 50 },
          ],
        }),
      ],
    ]);
  });

  it("keeps the last half hour", async () => {
    h.stats = { "c-app": stats(1) };
    h.redis.set(`metrics:ring:${id.app}`, Array(60).fill(JSON.stringify({ cpu: 0 })));
    await tick("metrics");
    expect(live(id.app)).toHaveLength(60);
    expect(live(id.app).at(-1)).toMatchObject({ cpu: 1 });
  });

  it("one that fails does not stop the rest, and only an odd failure is logged", async () => {
    h.stats = { "c-app": new Error("broken pipe"), "c-game": stats(1) };
    await tick("metrics");
    expect(live(id.game)).toHaveLength(1);
    expect(vi.mocked(console.error).mock.calls.flat().join()).toContain("broken pipe");
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});

describe("alerts", () => {
  const rule = async (values: object = {}) =>
    (
      await db
        .insert(alertRules)
        .values({
          serviceType: "application",
          serviceId: id.app,
          metric: "cpu",
          operator: "gt",
          threshold: 80,
          channel: "slack",
          channelConfig: { url: "https://x" },
          cooldownMinutes: 15,
          ...values,
        })
        .returning()
    )[0]!.id;
  const events = () => db.query.alertEvents.findMany({ orderBy: asc(alertEvents.createdAt) });

  it("are raised past the threshold, once per cooldown", async () => {
    const ruleId = await rule();
    h.stats = { "c-app": stats(80) };
    await tick("metrics");
    expect(await events()).toEqual([]);

    h.stats = { "c-app": stats(90.25) };
    await tick("metrics");
    await tick("metrics");
    const message = 'CPU on "web" is 90.3 (threshold > 80)';
    const [event, ...others] = await events();
    expect(others).toEqual([]);
    expect(event).toMatchObject({
      ruleId,
      serviceType: "application",
      serviceId: id.app,
      serviceName: "web",
      metric: "cpu",
      value: 90.25,
      message,
      resolvedAt: null,
    });
    expect(h.ttl.get(`alert:cooldown:${ruleId}`)).toBe(900);
    expect(h.notified).toEqual([
      [
        "slack",
        { url: "https://x" },
        {
          ruleId,
          eventId: event!.id,
          serviceId: id.app,
          serviceName: "web",
          serviceType: "application",
          metric: "cpu",
          value: 90.25,
          threshold: 80,
          operator: "gt",
          message,
        },
      ],
    ]);

    // It may be raised again after that.
    h.redis.delete(`alert:cooldown:${ruleId}`);
    await tick("metrics");
    expect(await events()).toHaveLength(2);
  });

  it("are resolved when it is back to normal, and whoever may see it is told", async () => {
    await rule();
    h.stats = { "c-app": stats(90) };
    await tick("metrics");
    h.stats = { "c-app": stats(10) };
    h.sent = [];
    await tick("metrics");
    const [event] = await events();
    expect(event!.resolvedAt).toBeInstanceOf(Date);
    const resolved = [
      id.app,
      "alert:resolved",
      { eventId: event!.id, serviceId: id.app, metric: "cpu" },
    ];
    expect(h.sent.filter(([, what]) => what === "alert:resolved")).toEqual([resolved]);
    await tick("metrics");
    expect(h.sent.filter(([, what]) => what === "alert:resolved")).toHaveLength(1);
  });

  it("may be about anything measured, below as well as above", async () => {
    const all = [
      { metric: "memory", operator: "lt", threshold: 60 },
      { metric: "net_rx", threshold: 10 },
      { metric: "net_tx", threshold: 20 },
      { metric: "cpu", threshold: 1, enabled: false },
      { metric: "disk", threshold: 0 },
    ];
    for (const values of all) await rule(values);
    h.stats = { "c-app": stats(10) };
    await tick("metrics");
    expect((await events()).map(({ message }) => message).sort()).toEqual([
      'Memory on "web" is 50.0 (threshold < 60)',
      'Network RX on "web" is 11.0 (threshold > 10)',
      'Network TX on "web" is 21.0 (threshold > 20)',
    ]);
  });

  it("also of a stack", async () => {
    await rule({ serviceId: id.stack, serviceType: "compose", threshold: 5 });
    h.containers[id.stack] = [{ Id: "s1", Names: ["/web"], State: "running" }];
    h.stats = { s1: stats(10) };
    await tick("metrics");
    expect(await events()).toMatchObject([{ serviceName: "blog", serviceType: "compose" }]);
  });
});

describe("the history", () => {
  const sample = (ts: number, value: number, extra: object = {}) =>
    JSON.stringify({
      ts,
      cpu: value,
      memPercent: value * 2,
      memUsed: value * 100,
      memTotal: 1,
      netRx: value * 10,
      netTx: value,
      diskUsed: value * 1000,
      ...extra,
    });
  const rows = () => db.query.metricSamples.findMany({ orderBy: asc(metricSamples.bucket) });
  const stored = (at: number, resolution: string, value: number, samples = 1) => ({
    serviceId: id.app,
    serviceType: "application",
    resolution,
    bucket: new Date(at),
    cpuAvg: value,
    cpuMax: value,
    memAvg: value,
    memMax: value,
    memUsed: value,
    diskUsed: value,
    netRx: value,
    netTx: value,
    samples,
  });

  it("gets a row per minute, and empties what was waiting", async () => {
    h.redis.set(`metrics:pending:${id.app}`, [
      sample(NOW, 10),
      sample(NOW + 30_000, 20),
      sample(NOW + MINUTE, 40, { diskUsed: undefined }),
    ]);
    h.redis.set(`metrics:pending:${id.stack}`, [sample(NOW, 1)]);
    h.redis.set(`metrics:pending:${id.game}`, [sample(NOW, 2)]);
    h.redis.set(`metrics:pending:${id.database}`, [sample(NOW, 3)]);
    await tick("rollup");
    const all = await rows();
    const mine = all.filter(({ serviceId }) => serviceId === id.app);
    expect(mine).toMatchObject([
      {
        serviceType: "application",
        resolution: "1m",
        bucket: new Date(NOW),
        cpuAvg: 15,
        cpuMax: 20,
        memAvg: 30,
        memMax: 40,
        memUsed: 1500,
        diskUsed: 15_000,
        netRx: 200,
        netTx: 20,
        samples: 2,
      },
      { bucket: new Date(NOW + MINUTE), cpuAvg: 40, diskUsed: 0, samples: 1 },
    ]);
    expect(all.map(({ serviceType }) => serviceType).sort()).toEqual([
      "application",
      "application",
      "compose",
      "database",
      "game_server",
    ]);
    expect(h.redis.has(`metrics:pending:${id.app}`)).toBe(false);
  });

  it("adds late samples to the minute they are of", async () => {
    await db.insert(metricSamples).values(stored(NOW, "1m", 10, 3));
    h.redis.set(`metrics:pending:${id.app}`, [sample(NOW, 50)]);
    await tick("rollup");
    expect(await rows()).toMatchObject([
      {
        cpuAvg: 20,
        cpuMax: 50,
        memAvg: 32.5,
        memMax: 100,
        memUsed: 1257,
        diskUsed: 12_507,
        netRx: 500,
        netTx: 50,
        samples: 4,
      },
    ]);
  });

  it("goes by the hour after two days, and is forgotten after ninety", async () => {
    const hour = 60 * MINUTE;
    const old = Math.floor((Date.now() - 50 * hour) / hour) * hour;
    await db
      .insert(metricSamples)
      .values([
        stored(old, "1m", 10, 2),
        stored(old + MINUTE, "1m", 20, 2),
        stored(Date.now() - hour, "1m", 5),
        stored(Date.now() - 89 * DAY, "1h", 7),
        stored(Date.now() - 91 * DAY, "1h", 8),
      ]);
    await tick("rollup");
    expect(await rows()).toMatchObject([
      { resolution: "1h", cpuAvg: 7 },
      {
        resolution: "1h",
        bucket: new Date(old),
        cpuAvg: 15,
        cpuMax: 20,
        memUsed: 15,
        netRx: 20,
        samples: 4,
      },
      { resolution: "1m", cpuAvg: 5 },
    ]);

    // Once an hour is enough.
    expect(h.ttl.get("metrics:rollup:compact:lock")).toBe(3600);
    await db.insert(metricSamples).values(stored(Date.now() - 95 * DAY, "1h", 9));
    await tick("rollup");
    expect(await rows()).toHaveLength(4);
  });

  it("waits for an hour to be whole, as minutes that came later would be lost", async () => {
    const hour = 60 * MINUTE;
    // Some minutes of that hour are over 48 hours old, and the rest are not.
    const clock = await db.execute(sql`select date_trunc('hour', now()) as hour`);
    const thisHour = +new Date(`${(clock as any).rows[0].hour}`);
    await db
      .insert(metricSamples)
      .values([
        stored(thisHour - 48 * hour, "1m", 10),
        stored(thisHour - 48 * hour - MINUTE, "1m", 20),
      ]);
    await tick("rollup");
    expect(await rows()).toMatchObject([
      { resolution: "1h", bucket: new Date(thisHour - 49 * hour) },
      { resolution: "1m", bucket: new Date(thisHour - 48 * hour) },
    ]);
  });
});

describe("disk", () => {
  it("is what a container wrote plus its volumes", async () => {
    await db.update(databases).set({ containerId: "0123456789ab" });
    h.df = {
      Volumes: [
        { Name: "v1", UsageData: { Size: 100 } },
        { Name: "v2", UsageData: { Size: -1 } },
        { Name: "v3" },
      ],
      Containers: [
        {
          Id: "c-app",
          SizeRw: 5,
          Mounts: [
            { Type: "volume", Name: "v1" },
            { Type: "volume", Name: "v2" },
            { Type: "bind", Name: "v1" },
          ],
        },
        { Id: "0123456789abcdef", Mounts: [{ Type: "volume", Name: "v1" }] },
      ],
    };
    await tick("disk");
    expect(h.redis.get(`metrics:disk:${id.app}`)).toBe("105");
    expect(h.redis.get(`metrics:disk:${id.database}`)).toBe("100");
    expect(h.ttl.get(`metrics:disk:${id.app}`)).toBe(900);
    expect(h.redis.has("metrics:disk:lock")).toBe(false);
  });

  it("of a stack, a game or replicas is that of all their containers", async () => {
    const labels = (service: string) => ({ "deploykit.service": service });
    const data = { Type: "volume", Name: "v1" };
    h.df = {
      Volumes: [{ Name: "v1", UsageData: { Size: 100 } }],
      Containers: [
        { Id: "s1", SizeRw: 1, Labels: labels(id.stack), Mounts: [data] },
        { Id: "s2", SizeRw: 2, Labels: labels(id.stack), Mounts: [data] },
        { Id: "c-game", SizeRw: 4, Labels: labels(id.game), Mounts: [data] },
        { Id: "c-app", SizeRw: 5, Labels: labels(id.app) },
        { Id: "c-app-2", SizeRw: 6, Labels: labels(id.app) },
      ],
    };
    await tick("disk");
    expect(h.redis.get(`metrics:disk:${id.stack}`)).toBe("103");
    expect(h.redis.get(`metrics:disk:${id.game}`)).toBe("104");
    expect(h.redis.get(`metrics:disk:${id.app}`)).toBe("11");
  });

  it("is not measured twice at once, and a failure keeps what was known", async () => {
    h.redis.set("metrics:disk:lock", "1");
    await tick("disk");
    expect(h.dfCalls).toBe(0);
    h.redis.delete("metrics:disk:lock");
    h.redis.set(`metrics:disk:${id.app}`, "7");
    h.df = new Error("busy");
    await tick("disk");
    expect(h.redis.get(`metrics:disk:${id.app}`)).toBe("7");
    expect(h.redis.has("metrics:disk:lock")).toBe(false);
  });

  it("asks Docker nothing if nothing runs", async () => {
    await db.update(applications).set({ status: "stopped" });
    await db.update(databases).set({ status: "stopped" });
    await db.update(composeServices).set({ status: "stopped" });
    await db.update(gameServers).set({ status: "stopped" });
    await tick("disk");
    expect(h.dfCalls).toBe(0);
  });
});

describe("logs", () => {
  /** As Docker sends it when there is no TTY. */
  const frame = (text: string, type = 1) => {
    const body = Buffer.from(text);
    const header = Buffer.alloc(8);
    header[0] = type;
    header.writeUInt32BE(body.length, 4);
    return Buffer.concat([header, body]);
  };
  const flush = () => timers.logs.find(({ ms }) => ms === 2000)!.run();
  const opened = () => h.sent.filter(([what]) => what === "opened").map(([, which]) => which);
  const kept = () => db.query.containerLogs.findMany({ orderBy: asc(containerLogs.timestamp) });

  beforeEach(async () => {
    // Closes the streams of the test before.
    await db.update(applications).set({ status: "stopped" });
    await db.update(databases).set({ status: "stopped" });
    await db.update(gameServers).set({ status: "stopped" });
    await tick("logs");
    await flush();
    await db.delete(containerLogs);
    await db.update(applications).set({ status: "running" }).where(eq(applications.id, id.app));
    await db.update(databases).set({ status: "running" });
    await db.update(gameServers).set({ status: "running" });
    h.sent = [];
  });

  it("are followed for every running container, and no more once it stops", async () => {
    h.containers[id.stack] = [
      { Id: "s1", Names: ["/web"], State: "running" },
      { Id: "s2", Names: ["/job"], State: "exited" },
    ];
    await tick("logs");
    await tick("logs");
    expect(opened().sort()).toEqual(["c-app", "c-db", "c-game", "s1"]);
    expect(logs.isCollected("c-app")).toBe(true);

    await db.update(applications).set({ status: "stopped" });
    await tick("logs");
    expect(h.sent).toContainEqual(["closed", "c-app"]);
    expect(logs.isCollected("c-app")).toBe(false);

    // One that ends by itself is opened again.
    h.streams["c-db"].emit("end");
    await tick("logs");
    expect(opened().filter((which) => which === "c-db")).toHaveLength(2);
  });

  it("are shown as they come, and kept without secrets", async () => {
    await tick("logs");
    h.streams["c-app"].emit(
      "data",
      Buffer.concat([
        frame("2027-01-10T12:00:00.5Z hello\n"),
        frame("2027-01-10T12:00:01Z ERROR DB_PASSWORD=hunter22 refused\n", 2),
        frame("  \n"),
        frame(`2027-01-10T12:00:02Z [warn] ${"x".repeat(9000)}`),
      ]),
    );
    expect(h.sent.filter(([what]) => what === "log").slice(0, 1)).toEqual([
      ["log", "c-app", "2027-01-10T12:00:00.5Z hello\n"],
    ]);
    expect(await kept()).toEqual([]);
    await flush();
    await vi.waitFor(async () => expect(await kept()).toHaveLength(3));
    const [hello, refused, long] = await kept();
    expect(hello).toMatchObject({
      serviceId: id.app,
      serviceType: "application",
      containerId: "c-app",
      stream: "stdout",
      level: null,
      message: "hello",
      timestamp: new Date("2027-01-10T12:00:00.500Z"),
    });
    expect(refused).toMatchObject({ stream: "stderr", level: "error" });
    expect(refused!.message).not.toContain("hunter22");
    expect(long).toMatchObject({ level: "warn" });
    expect(long!.message).toHaveLength(8000);
  });

  it("are kept once, whatever is restarted", async () => {
    const line = (second: number) => frame(`2027-01-10T12:00:0${second}.1239Z ${second}\n`);
    await db.insert(containerLogs).values({
      serviceId: id.app,
      serviceType: "application",
      containerId: "c-app",
      message: "1",
      timestamp: new Date("2027-01-10T12:00:01.123Z"),
    });
    // The API has just started: it asks for what came after the last line.
    await tick("logs");
    expect(h.logOptions["c-app"]).toMatchObject({
      since: Date.UTC(2027, 0, 10, 12, 0, 1, 123) / 1000,
    });
    // Of one with nothing stored, how it started counts too.
    expect(h.logOptions["c-db"]).toMatchObject({ tail: 1000 });
    expect(h.logOptions["c-db"].since).toBeUndefined();
    h.streams["c-app"].emit("data", Buffer.concat([line(1), line(2)]));
    expect(h.sent.filter(([what]) => what === "log")).toHaveLength(1);

    // Its stream was cut before anything was stored.
    h.streams["c-app"].emit("end");
    await tick("logs");
    h.streams["c-app"].emit("data", Buffer.concat([line(2), line(3)]));
    await flush();
    await vi.waitFor(async () => expect(await kept()).toHaveLength(3));
    expect((await kept()).map(({ message }) => message)).toEqual(["1", "2", "3"]);
  });

  it("are whole, however Docker cuts them", async () => {
    await tick("logs");
    const all = Buffer.concat([
      frame("2027-01-10T12:00:01Z año\n"),
      frame("2027-01-10T12:00:02Z second\n", 2),
      frame("2027-01-10T12:00:03Z third\n"),
    ]);
    for (const byte of all) h.streams["c-app"].emit("data", Buffer.from([byte]));
    await flush();
    await vi.waitFor(async () => expect(await kept()).toHaveLength(3));
    expect((await kept()).map(({ message, stream }) => [message, stream])).toEqual([
      ["año", "stdout"],
      ["second", "stderr"],
      ["third", "stdout"],
    ]);
  });

  it("of a container with a TTY, which have no frames, are kept by line", async () => {
    await tick("logs");
    h.streams["c-app"].emit("data", Buffer.from("2027-01-10T12:00:01Z one\r\n2027-01-10T12:"));
    h.streams["c-app"].emit("data", Buffer.from("00:02Z two\r\n2027-01-10T12:00:03Z last"));
    h.streams["c-app"].emit("end");
    await tick("logs"); // Followed again, for the next test to close it.
    await flush();
    await vi.waitFor(async () => expect(await kept()).toHaveLength(3));
    expect((await kept()).map(({ message }) => message)).toEqual(["one", "two", "last"]);
  });

  it("are kept even if one has a character PostgreSQL refuses", async () => {
    await tick("logs");
    h.streams["c-app"].emit("data", frame("2027-01-10T12:00:01Z a\0b\n"));
    h.streams["c-db"].emit("data", frame("2027-01-10T12:00:02Z quiet\n"));
    await flush();
    await vi.waitFor(async () => expect(await kept()).toHaveLength(2));
    expect((await kept()).map(({ message }) => message)).toEqual(["ab", "quiet"]);
  });

  it("of a quiet service are not lost because another prints too much", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await tick("logs");
    h.streams["c-app"].emit("data", frame("2027-01-10T12:00:00Z quiet\n"));
    for (let i = 0; i < 5010; i++) {
      h.streams["c-game"].emit("data", frame(`2027-01-10T12:00:01Z ${i}\n`));
    }
    await flush();
    await vi.waitFor(async () => expect(await kept()).toHaveLength(5000));
    const lines = await kept();
    expect(lines[0]).toMatchObject({ serviceId: id.app, message: "quiet" });
    // The newest ones of the noisy one.
    expect(lines.some(({ message }) => message === "5009")).toBe(true);
    expect(lines.some(({ message }) => message === "0")).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Dropped 11 log line(s)"));
  });

  it("are followed once, even if asked for twice at the same time", async () => {
    await Promise.all([logs.ensureLogStream("c-old"), logs.ensureLogStream("c-old")]);
    expect(opened()).toEqual(["c-old"]);
    h.streams["c-old"].emit("end");
  });

  it("someone only watches are shown, not kept", async () => {
    await logs.ensureLogStream("c-old");
    h.streams["c-old"].emit("data", frame("2027-01-10T12:00:00Z hi"));
    expect(h.sent).toContainEqual(["log", "c-old", "2027-01-10T12:00:00Z hi"]);
    expect(h.logOptions["c-old"]).toMatchObject({ tail: 50 });
    expect(logs.isCollected("c-old")).toBe(false);
    await flush();
    expect(await kept()).toEqual([]);
  });

  it("are deleted after a week, at most every six hours", async () => {
    const line = (days: number) => ({
      serviceId: id.app,
      serviceType: "application",
      containerId: "c",
      message: `${days}`,
      timestamp: new Date(),
      createdAt: new Date(Date.now() - days * DAY),
    });
    await db.insert(containerLogs).values([line(6), line(8)]);
    await tick("logCleanup");
    expect(await kept()).toMatchObject([{ message: "6" }]);
    expect(h.ttl.get("logs:cleanup:lock")).toBe(21_600);
    await db.insert(containerLogs).values(line(9));
    await tick("logCleanup");
    expect(await kept()).toHaveLength(2);
  });
});

it("the audit log forgets after ninety days, only at four in the morning", async () => {
  const entry = (days: number) => ({
    action: `${days}`,
    createdAt: new Date(Date.now() - days * DAY),
  });
  await db.insert(auditLogs).values([entry(89), entry(92)]);
  const hour = vi.spyOn(Date.prototype, "getHours").mockReturnValue(3);
  await tick("audit");
  expect(await db.query.auditLogs.findMany()).toHaveLength(2);
  hour.mockReturnValue(4);
  await tick("audit");
  expect(await db.query.auditLogs.findMany()).toMatchObject([{ action: "89" }]);
});
