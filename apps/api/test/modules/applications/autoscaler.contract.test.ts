import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { applications, auditLogs, domains, projects } from "../../../src/db/schema/index";
import { captureTimers } from "../../support/capture-timers";

import type { DB } from "../../../src/db/index";
import type { CapturedTimer } from "../../support/capture-timers";

/**
 * When the autoscaler adds and takes replicas, on a real database with Docker
 * faked. Written against it as it was before it joined this module; only the
 * path it is imported from has changed since.
 */

const h = vi.hoisted(() => ({
  db: undefined as any,
  remote: false,
  cpu: 0,
  memory: 0,
  running: 1,
  noStats: [] as string[],
  scaled: [] as unknown[],
  fail: undefined as Error | undefined,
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
vi.mock("../../../src/shared/infrastructure/docker/docker-for-server", () => ({
  getDockerForServer: async () => ({
    isRemote: h.remote,
    docker: {
      listServiceContainers: async () => [
        ...Array.from({ length: h.running }, (_, i) => ({ id: `r${i}`, state: "running" })),
        { id: "dead", state: "exited" },
      ],
      getStats: async (id: string) =>
        h.noStats.includes(id) ? null : { cpu: h.cpu, memory: { percent: h.memory } },
      scaleService: async (id: string, target: number) => {
        if (h.fail) throw h.fail;
        h.scaled.push([id, target]);
        h.running = target;
        return target;
      },
    },
  }),
}));

let db: DB;
let close: () => Promise<void>;
let timers: CapturedTimer[];
let appId: string;
let now = Date.UTC(2027, 0, 1);

beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  const { startAutoscaleScheduler } =
    await import("../../../src/modules/applications/applications.module");
  timers = captureTimers(startAutoscaleScheduler);
}, 60_000);
afterAll(() => close?.());

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(Date, "now").mockImplementation(() => now);
  await db.delete(projects);
  await db.delete(auditLogs);
  const [project] = await db.insert(projects).values({ name: "p" }).returning();
  const [app] = await db
    .insert(applications)
    .values({
      projectId: project!.id,
      name: "web",
      sourceType: "github",
      status: "running",
      autoscaleEnabled: true,
      autoscaleMin: 1,
      autoscaleMax: 3,
      autoscaleCpuTarget: 60,
      autoscaleCooldown: 180,
    })
    .returning();
  appId = app!.id;
  await db.insert(domains).values({ applicationId: appId, domain: "web.io", port: 80 } as any);
  Object.assign(h, { remote: false, cpu: 0, memory: 0, running: 1, noStats: [], scaled: [] });
  h.fail = undefined;
});

/** Half a minute passes each time. */
const ticks = async (count: number) => {
  for (let i = 0; i < count; i++) {
    now += 30_000;
    await timers.at(-1)!.run();
  }
};
const configure = (values: Partial<typeof applications.$inferInsert>) =>
  db.update(applications).set(values).where(eq(applications.id, appId));
const replicas = async () => (await db.query.applications.findFirst())!.replicas;

it("looks every half minute", () => {
  expect(timers.map(({ ms, repeats }) => [ms, repeats])).toEqual([
    [15_000, false],
    [30_000, true],
  ]);
});

it("adds a replica after a minute above target, then waits", async () => {
  h.cpu = 90;
  await ticks(2);
  expect(h.scaled).toEqual([]);
  await ticks(1);
  expect(h.scaled).toEqual([[appId, 2]]);
  expect(await replicas()).toBe(2);
  expect(await db.query.auditLogs.findMany()).toMatchObject([
    {
      userEmail: "system@autoscaler",
      userId: null,
      action: "application.autoscale",
      resourceType: "application",
      resourceId: appId,
      resourceName: "web",
      metadata: {
        direction: "up",
        from: 1,
        to: 2,
        avgCpu: 90,
        avgMem: 0,
        cpuTarget: 60,
        memTarget: null,
      },
    },
  ]);
  await ticks(5);
  expect(h.scaled).toHaveLength(1);
  await ticks(1);
  expect(h.scaled.at(-1)).toEqual([appId, 3]);
  await ticks(20);
  expect(h.scaled).toHaveLength(2);
});

it("a calm moment starts the minute again", async () => {
  for (let i = 0; i < 3; i++) {
    h.cpu = 90;
    await ticks(2);
    h.cpu = 40;
    await ticks(1);
  }
  expect(h.scaled).toEqual([]);
});

it("takes one away after five minutes well below target", async () => {
  Object.assign(h, { running: 3, cpu: 31 });
  await ticks(15);
  expect(h.scaled).toEqual([]);
  h.cpu = 29;
  await ticks(10);
  expect(h.scaled).toEqual([]);
  await ticks(1);
  expect(h.scaled).toEqual([[appId, 2]]);
  expect(await db.query.auditLogs.findMany()).toMatchObject([{ metadata: { direction: "down" } }]);
});

it("goes by memory too: either one adds, both must be low to take away", async () => {
  await configure({ autoscaleMemTarget: 50 });
  Object.assign(h, { running: 2, cpu: 0, memory: 40 });
  await ticks(12);
  expect(h.scaled).toEqual([]);
  h.memory = 51;
  await ticks(3);
  expect(h.scaled).toEqual([[appId, 3]]);
});

it("counts CPU as a share of what the application may use", async () => {
  await configure({ cpuLimit: 2000 });
  h.cpu = 110;
  await ticks(4);
  expect(h.scaled).toEqual([]);
  await configure({ cpuLimit: 500 });
  h.cpu = 31;
  await ticks(3);
  expect(h.scaled).toEqual([[appId, 2]]);
});

it("keeps within its bounds at once", async () => {
  Object.assign(h, { running: 5, cpu: 45 });
  await ticks(1);
  expect(h.scaled).toEqual([[appId, 3]]);
  await configure({ autoscaleMin: 2 });
  h.running = 1;
  await ticks(1);
  expect(h.scaled.at(-1)).toEqual([appId, 2]);
});

it("a failure changes nothing, and it tries again", async () => {
  Object.assign(h, { cpu: 90, fail: new Error("no space") });
  await ticks(3);
  expect(await replicas()).toBe(1);
  expect(await db.query.auditLogs.findMany()).toEqual([]);
  h.fail = undefined;
  await ticks(1);
  expect(h.scaled).toEqual([[appId, 2]]);
});

it("does not undo what is edited meanwhile", async () => {
  h.cpu = 90;
  await configure({ branch: "edited" });
  await ticks(3);
  expect(await db.query.applications.findFirst()).toMatchObject({ branch: "edited", replicas: 2 });
});

it("leaves alone what it cannot or need not scale", async () => {
  h.cpu = 90;
  const cases: [string, () => unknown, () => unknown][] = [
    [
      "disabled",
      () => configure({ autoscaleEnabled: false }),
      () => configure({ autoscaleEnabled: true }),
    ],
    ["stopped", () => configure({ status: "stopped" }), () => configure({ status: "running" })],
    ["remote", () => (h.remote = true), () => (h.remote = false)],
    [
      "no target",
      () => configure({ autoscaleCpuTarget: null }),
      () => configure({ autoscaleCpuTarget: 60 }),
    ],
    ["none running", () => (h.running = 0), () => (h.running = 1)],
    ["no stats", () => (h.noStats = ["r0"]), () => (h.noStats = [])],
    ["no domain", () => db.delete(domains), () => {}],
  ];
  for (const [name, on, off] of cases) {
    await on();
    await ticks(4);
    expect(h.scaled, name).toEqual([]);
    await off();
  }
});
