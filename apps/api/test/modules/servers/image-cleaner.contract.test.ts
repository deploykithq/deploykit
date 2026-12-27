import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { applications, deployments, projects, servers } from "../../../src/db/schema/index";
import { captureTimers } from "../../support/capture-timers";

import type { DB } from "../../../src/db/index";
import type { CapturedTimer } from "../../support/capture-timers";

/**
 * Which images a cleanup deletes, on a real database with Docker and SSH
 * faked. Written against the cleaner as it was before it joined this module;
 * only the paths it is imported from have changed since.
 */

const h = vi.hoisted(() => ({
  db: undefined as any,
  images: [] as { Id: string; RepoTags: string[] | null; Size: number }[],
  removed: [] as string[],
  fail: {} as Record<string, string>,
  pruned: 0,
  asked: undefined as any,
  commands: [] as string[],
  remoteImages: "",
  unreachable: false,
  noDocker: false,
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
vi.mock("../../../src/shared/infrastructure/docker/docker-daemon", () => ({
  docker: {
    listImages: async (options: unknown) => ((h.asked = options), h.images),
    getImage: (id: string) => ({
      remove: async (options: unknown) => {
        expect(options).toEqual({ force: false });
        if (h.fail[id]) throw new Error(h.fail[id]);
        h.removed.push(id);
      },
    }),
    pruneImages: async () => (h.pruned++, { SpaceReclaimed: 1000 }),
  },
}));
vi.mock("../../../src/shared/infrastructure/docker/docker-for-server", () => ({
  getDockerForServer: async () => {
    if (h.unreachable) throw new Error("timeout");
    return {
      isRemote: true,
      docker: {
        shell: {
          // With `sudo` when it takes it, which only the shell knows.
          docker: async (command: string) => {
            h.commands.push(command);
            const isList = command.startsWith("images");
            if (isList && h.noDocker) return { stdout: "", stderr: "no permission", code: 1 };
            if (isList) return { stdout: h.remoteImages, stderr: "", code: 0 };
            return { stdout: command.includes("bad") ? "Error response" : "", stderr: "", code: 0 };
          },
        },
      },
    };
  },
}));

let db: DB;
let close: () => Promise<void>;
let timers: CapturedTimer[];
let cleaner: {
  pruneServerImages: (options: object) => Promise<unknown>;
  pruneAllServers: (options: object) => Promise<any[]>;
};
let projectId: string;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  cleaner = await import("../../../src/modules/servers/infrastructure/runtime/image-cleaner");
  const { startImageCleanupScheduler } =
    await import("../../../src/modules/servers/servers.module");
  timers = captureTimers(startImageCleanupScheduler);
}, 60_000);
afterAll(() => close?.());

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await db.delete(projects);
  await db.delete(servers);
  projectId = (await db.insert(projects).values({ name: "p" }).returning())[0]!.id;
  Object.assign(h, { images: [], removed: [], fail: {}, pruned: 0, commands: [] });
  Object.assign(h, { remoteImages: "", unreachable: false, noDocker: false });
});

const image = (tag: string | null, Id = tag ?? "dangling") => ({
  Id,
  RepoTags: tag ? [`deploykit/${tag}`] : null,
  Size: 100,
});
/** An application that runs `live`, with these deployments, oldest first. */
const application = async (
  live: string | null,
  history: [string, string][] = [],
  values: object = {},
) => {
  const [app] = await db
    .insert(applications)
    .values({
      projectId,
      name: "web",
      sourceType: "github",
      status: "running",
      containerImage: live && `deploykit/${live}`,
      ...values,
    })
    .returning();
  let at = Date.UTC(2027, 0, 1);
  for (const [tag, status] of history) {
    await db.insert(deployments).values({
      applicationId: app!.id,
      imageName: `deploykit/${tag}`,
      status,
      createdAt: new Date((at += 1000)),
    });
  }
};

describe("on this server", () => {
  it("deletes what nothing runs and no rollback needs", async () => {
    await application("web:1", [
      ["web:2", "success"],
      ["web:3", "success"],
      ["web:4", "success"],
      ["web:5", "success"],
    ]);
    h.images = [...[1, 2, 3, 4, 5].map((n) => image(`web:${n}`)), image("gone:1"), image(null)];
    expect(await cleaner.pruneServerImages({ serverId: null, keep: 3 })).toEqual({
      serverId: null,
      serverName: "Local",
      imagesRemoved: 3,
      bytesFreed: 1300,
      errors: [],
      dryRun: false,
    });
    expect(h.removed).toEqual(["web:2", "gone:1", "dangling"]);
    expect(h.pruned).toBe(1);
    expect(h.asked).toEqual({ filters: { reference: ["deploykit/*"] } });
  });

  it("keeps what worked, however many failed or went back to the same since", async () => {
    await application("web:3", [
      ["web:0", "success"],
      ["web:1", "success"],
      ["web:2", "success"],
      ["web:3", "success"],
      ["web:3", "success"],
      ["web:3", "success"],
      ["web:4", "failed"],
      ["web:5", "failed"],
      ["web:6", "failed"],
    ]);
    h.images = [0, 1, 2, 3, 4, 5, 6].map((n) => image(`web:${n}`));
    await cleaner.pruneServerImages({ serverId: null, keep: 3 });
    expect(h.removed).toEqual(["web:0", "web:4", "web:5", "web:6"]);
  });

  it("keeps the one a deployment under way has just built", async () => {
    await application("web:1", [["web:1", "success"]]);
    const [app] = await db.select().from(applications);
    const values = { applicationId: app!.id, status: "deploying" };
    await db.insert(deployments).values([
      { ...values, commitHash: "a".repeat(40) },
      { ...values, commitHash: "b".repeat(40), status: "failed" },
      { ...values, status: "building" },
    ]);
    h.images = [image("web:1"), image(`${app!.name}:${"a".repeat(12)}`)];
    h.images.push(image(`${app!.name}:${"b".repeat(12)}`));
    await cleaner.pruneServerImages({ serverId: null });
    expect(h.removed).toEqual([`${app!.name}:${"b".repeat(12)}`]);
  });

  it("only counts, on a dry run", async () => {
    h.images = [image("a:1"), image("b:1")];
    expect(await cleaner.pruneServerImages({ dryRun: true })).toMatchObject({
      imagesRemoved: 2,
      bytesFreed: 200,
      dryRun: true,
    });
    expect([h.removed, h.pruned]).toEqual([[], 0]);
  });

  it("an image in use is no error; anything else is told", async () => {
    h.images = [image("a:1"), image("b:1"), image("c:1")];
    h.fail = { "a:1": "conflict: used by stopped container", "b:1": "disk broken" };
    expect(await cleaner.pruneServerImages({})).toMatchObject({
      imagesRemoved: 1,
      errors: ["Failed to remove deploykit/b:1: disk broken"],
    });
  });
});

describe("on a remote server", () => {
  let serverId: string;
  beforeEach(async () => {
    serverId = (
      await db
        .insert(servers)
        .values({ name: "far", host: "10.0.0.9", isLocal: false } as any)
        .returning()
    )[0]!.id;
  });

  it("goes by the applications there", async () => {
    await application("here:1");
    await application("web:1", [["web:2", "success"]], { serverId, status: "stopped" });
    h.remoteImages =
      "deploykit/web:1 i1 1MB\ndeploykit/web:2 i2 1MB\ndeploykit/here:1 i3 1MB\ndeploykit/x:1 bad 1MB\n";
    expect(await cleaner.pruneServerImages({ serverId })).toMatchObject({
      serverId,
      serverName: "far",
      imagesRemoved: 1,
      errors: [],
    });
    expect(h.commands.slice(1)).toEqual([
      "rmi i3 2>&1 || true",
      "rmi bad 2>&1 || true",
      "image prune -f 2>&1 || true",
    ]);
  });

  it("tells that it could not look", async () => {
    h.noDocker = true;
    expect(await cleaner.pruneServerImages({ serverId })).toMatchObject({
      imagesRemoved: 0,
      errors: ["List images failed on remote: no permission"],
    });
  });

  it("one out of reach does not stop the others", async () => {
    await db.insert(servers).values({ name: "me", host: "localhost", isLocal: true } as any);
    h.unreachable = true;
    h.images = [image("a:1")];
    expect(await cleaner.pruneAllServers({ keep: 3 })).toMatchObject([
      { serverName: "Local", imagesRemoved: 1 },
      { serverName: "far", errors: ["SSH connection failed: timeout"] },
    ]);
  });
});

it("cleans every server at three in the morning", async () => {
  expect(timers.map(({ ms, repeats }) => [ms, repeats])).toEqual([[3_600_000, true]]);
  h.images = [image("a:1")];
  const hour = vi.spyOn(Date.prototype, "getHours").mockReturnValue(4);
  await timers[0]!.run();
  expect(h.removed).toEqual([]);
  hour.mockReturnValue(3);
  await timers[0]!.run();
  expect(h.removed).toEqual(["a:1"]);
});
