import { parse } from "yaml";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  composeDomains,
  composeServices,
  deployments,
  projects,
} from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";

/**
 * What happens to a job of the `compose-deploy` queue: the real worker on a
 * real database, with BullMQ, Compose, the lock, the socket and notifications
 * faked. Written against the worker as it was before it joined this module;
 * only the path it is imported from has changed since.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  return {
    db: undefined as any,
    process: undefined as unknown as (job: { data: any }) => Promise<void>,
    options: undefined as any,
    /** Every effect but logs, in order, as [what, ...arguments]. */
    calls: [] as unknown[][],
    fail: {} as Record<string, Error>,
    available: true,
    busy: false,
    prints: "Pulling web\n",
    logged: "",
    whileStarting: undefined as undefined | (() => Promise<unknown>),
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
    on() {}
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
vi.mock("../../../src/shared/infrastructure/deployments/deploy-lock", () => ({
  hasActiveComposeDeployment: vi.fn(),
  hasActiveDeployment: vi.fn(),
  acquireDeployLock: async (id: string, token: string, onWait: () => void) => {
    did("lock", id, token);
    if (h.busy) onWait();
  },
  releaseDeployLock: async (id: string, token: string) => did("unlock", id, token),
}));
vi.mock("../../../src/shared/infrastructure/realtime/socket", () => ({
  emitDeployLog: (_id: string, text: string) => void (h.logged += text),
  emitDeployStatus: (...args: unknown[]) => did("status", ...args),
  emitServiceStatus: vi.fn(),
}));
vi.mock("../../../src/modules/notifications/infrastructure/runtime/notifier", () => ({
  fireNotification: async (event: unknown) => {
    did("notify", event);
    throw new Error("nobody listens");
  },
}));
vi.mock("../../../src/shared/infrastructure/compose/compose-for-server", () => ({
  getComposeRunnerForServer: async (serverId: string | null) => ({
    isRemote: !!serverId,
    runner: {
      available: async () => h.available,
      writeStack: async (files: unknown) => did("write", files),
      up: async ({ onLog, ...options }: any) => {
        onLog(h.prints);
        did("up", options);
        await h.whileStarting?.();
      },
    },
  }),
}));

let db: DB;
let close: () => Promise<void>;
let stackId: string;
let projectId: string;
let deploymentId: string;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  const { startComposeDeployWorker } = await import("../../../src/modules/compose/compose.module");
  startComposeDeployWorker();
}, 60_000);
afterAll(() => close?.());

beforeEach(async () => {
  await db.delete(projects);
  const { encryptEnvVars } = await import("../../../src/shared/infrastructure/security/encryption");
  projectId = (await db.insert(projects).values({ name: "p" }).returning())[0]!.id;
  stackId = (
    await db
      .insert(composeServices)
      .values({
        projectId,
        name: "blog",
        composeFile:
          "services:\n  web:\n    image: nginx\n    ports: ['80:80']\n  db:\n    image: pg\n",
        envVars: encryptEnvVars({ PASSWORD: "s3cret" }),
        mounts: [{ filePath: "nginx.conf", content: "conf" }],
      })
      .returning()
  )[0]!.id;
  await db.insert(composeDomains).values([
    { composeServiceId: stackId, serviceName: "web", domain: "blog.io", port: 80, path: "/a" },
    { composeServiceId: stackId, serviceName: "web", domain: "b.io", port: 80, https: false },
  ]);
  deploymentId = (
    await db.insert(deployments).values({ composeServiceId: stackId, status: "queued" }).returning()
  )[0]!.id;
  Object.assign(h, { calls: [], fail: {}, available: true, busy: false, logged: "" });
  h.whileStarting = undefined;
  h.prints = "Pulling web\n";
});

const run = (mode = "up", composeServiceId = stackId) =>
  h.process({ data: { deploymentId, composeServiceId, mode } }).then(
    () => "ok",
    (err: Error) => err.message,
  );
const deployment = async () =>
  (await db.query.deployments.findFirst({ where: eq(deployments.id, deploymentId) }))!;
const stack = async () =>
  (await db.query.composeServices.findFirst({ where: eq(composeServices.id, stackId) }))!;
const call = (what: string) => h.calls.find(([name]) => name === what)?.slice(1) as any[];

it("takes two stacks at a time, and never a job twice", () => {
  expect(h.options).toMatchObject({
    queue: "compose-deploy",
    concurrency: 2,
    maxStalledCount: 0,
    lockDuration: 120_000,
  });
});

describe("a deployment", () => {
  it("writes the stack, then starts it", async () => {
    expect(await run()).toBe("ok");
    expect(h.calls.map(([name]) => name)).toEqual([
      "lock",
      "status",
      "write",
      "up",
      "status",
      "notify",
      "unlock",
    ]);
    const [files] = call("write");
    expect(files).toMatchObject({
      stackId,
      env: { PASSWORD: "s3cret" },
      mounts: [{ filePath: "nginx.conf", content: "conf" }],
    });
    const { web, db: database } = parse(files.composeFile).services;
    expect(web.labels).toMatchObject({
      "deploykit.service": stackId,
      "deploykit.project": projectId,
      "deploykit.compose.service": "web",
    });
    const labels = JSON.stringify(web.labels);
    for (const expected of ["blog.io", "/a", "b.io", "letsencrypt"]) {
      expect(labels).toContain(expected);
    }
    expect(web.ports).toBeUndefined();
    expect(JSON.stringify(database.labels)).not.toContain("traefik");
    expect(call("up")).toEqual([{ stackId, stackName: "blog", forceRecreate: false, pull: false }]);
    expect(await stack()).toMatchObject({ status: "running" });
    expect(await deployment()).toMatchObject({
      status: "success",
      startedAt: expect.any(Date),
      finishedAt: expect.any(Date),
      errorMessage: null,
    });
  });

  it("tells whoever watches, and the project", async () => {
    await run();
    expect(h.calls.filter(([name]) => name === "status")).toEqual([
      ["status", deploymentId, "deploying", { composeServiceId: stackId }],
      ["status", deploymentId, "success", { composeServiceId: stackId }],
    ]);
    expect(call("notify")).toEqual([
      {
        event: "deploy.success",
        projectId,
        title: "Deploy succeeded: blog",
        message: "Stack blog deployed successfully.",
        meta: { composeServiceId: stackId, composeServiceName: "blog", deploymentId },
      },
    ]);
    for (const line of ["Writing 1 configuration file(s)", "Pulling web", "✓ Stack deployed!"]) {
      expect(h.logged).toContain(line);
    }
    expect(h.logged).toContain("→ https://blog.io/a\n");
    expect(h.logged).toContain("→ http://b.io\n");
    expect(h.logged).not.toContain("remote");
    await vi.waitFor(async () =>
      expect((await deployment()).deployLogs).toHaveLength(h.logged.length),
    );
  });

  it("again pulls and recreates everything", async () => {
    await run("redeploy");
    expect(call("up")[0]).toMatchObject({ forceRecreate: true, pull: true });
  });

  it("prints no secrets", async () => {
    h.prints = "DATABASE_PASSWORD=hunter22\n";
    await run();
    expect(h.logged).not.toContain("hunter22");
    await vi.waitFor(async () =>
      expect((await deployment()).deployLogs).toContain("Stack deployed"),
    );
    expect((await deployment()).deployLogs).not.toContain("hunter22");
  });

  it("waits for the one before it", async () => {
    h.busy = true;
    await run();
    expect(call("lock")).toEqual([stackId, deploymentId]);
    expect(h.logged).toContain("Another deployment of this stack is in progress");
    expect(h.calls.at(-1)).toEqual(["unlock", stackId, deploymentId]);
  });

  it("does not undo what is edited meanwhile", async () => {
    // As Compose starts it, long after it was read.
    h.whileStarting = () => db.update(composeServices).set({ composeFile: "edited" });
    await run();
    expect(await stack()).toMatchObject({ composeFile: "edited" });
  });
});

describe("a deployment that fails", () => {
  it("says why, everywhere", async () => {
    h.fail = { up: new Error("port taken") };
    expect(await run()).toBe("port taken");
    expect(await deployment()).toMatchObject({
      status: "failed",
      errorMessage: "port taken",
      finishedAt: expect.any(Date),
    });
    expect((await stack()).status).toBe("error");
    expect(h.logged).toContain("✗ Deployment failed: port taken\n");
    expect(h.calls.slice(-3)).toEqual([
      ["status", deploymentId, "failed", { composeServiceId: stackId, error: "port taken" }],
      [
        "notify",
        {
          event: "deploy.failed",
          projectId,
          title: "Deploy failed: blog",
          message: "Deployment of stack blog failed: port taken",
          meta: {
            composeServiceId: stackId,
            composeServiceName: "blog",
            deploymentId,
            error: "port taken",
          },
        },
      ],
      ["unlock", stackId, deploymentId],
    ]);
  });

  it("starts nothing without Compose, or with a domain that leads nowhere", async () => {
    h.available = false;
    expect(await run()).toMatch(/plugin is not available on the target host/);
    h.available = true;
    await db.update(composeDomains).set({ serviceName: "gone" });
    expect(await run()).toMatch(/routes to service "gone"/);
    expect(call("up")).toBeUndefined();
    expect(call("write")).toBeUndefined();
  });

  it("because the stack is gone still ends", async () => {
    expect(await run("up", "00000000-0000-4000-8000-000000000000")).toBe(
      "Compose service not found",
    );
    expect(await deployment()).toMatchObject({
      status: "failed",
      errorMessage: "Compose service not found",
    });
    expect(call("notify")).toBeUndefined();
    expect(h.calls.at(-1)![0]).toBe("unlock");
  });
});
