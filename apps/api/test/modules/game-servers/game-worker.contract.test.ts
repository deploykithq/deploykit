import * as fs from "fs";
import { tmpdir } from "os";
import * as path from "path";
import { Readable } from "stream";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { gameSpecSchema } from "@deploykit/shared";

import { gameServerBackups, gameServers, projects } from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";

/**
 * What happens to a job of the `game-backup` queue: the real worker on a real
 * database, with real files, and with BullMQ, Docker, the console and
 * notifications faked. Written against the worker as it was before it joined
 * this module; only paths have changed since.
 */

const h = vi.hoisted(() => ({
  db: undefined as any,
  process: undefined as unknown as (job: { name: string; data: any }) => Promise<void>,
  options: undefined as any,
  failed: undefined as unknown as (job: any, err: Error) => void,
  root: "",
  /** Every effect on containers, in order, as [what, ...arguments]. */
  calls: [] as unknown[][],
  fail: {} as Record<string, Error>,
  running: false,
  /** Answers of commands run in a helper, by their first words. */
  exits: {} as Record<string, number>,
  tar: { code: 0, output: "ARCHIVE" },
  games: {} as Record<string, any>,
  modEnv: { env: {} as Record<string, string>, secretKeys: [] as string[] },
  jobs: [] as unknown[],
}));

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
  createQueue: (name: string) =>
    ({ "game-backup": { getJobs: async () => h.jobs } })[name] ?? {},
}));
vi.mock("../../../src/shared/infrastructure/docker/docker-daemon", async (orig) => ({
  ...(await orig<typeof import("../../../src/shared/infrastructure/docker/docker-daemon")>()),
  docker: { modem: { demuxStream: (stream: Readable, out: any) => stream.pipe(out) } },
}));
vi.mock("../../../src/shared/infrastructure/realtime/socket", () => ({ emitServiceStatus: vi.fn(), emitContainerLog: vi.fn() }));
vi.mock("../../../src/modules/notifications/infrastructure/runtime/notifier", () => ({
  fireNotification: async ({ event, title }: any) => did("notify", event, title),
}));
vi.mock("../../../src/shared/infrastructure/docker/docker-for-server", () => ({
  getDockerForServer: async () => ({
    docker: { pullImage: async (image: string) => did("pull", image) },
  }),
}));
vi.mock("../../../src/modules/game-servers/infrastructure/catalogues/game-catalog", () => ({
  getGame: async (id: string) => h.games[id] ?? null,
}));
vi.mock("../../../src/modules/game-servers/infrastructure/containers/game-console", async (orig) => ({
  ...(await orig<typeof import("../../../src/modules/game-servers/infrastructure/containers/game-console")>()),
  isRunning: async () => h.running,
  sendConsoleCommand: async (_row: unknown, command: string) => did("console", command),
}));
vi.mock("../../../src/modules/game-servers/infrastructure/catalogues/game-mods", async (orig) => ({
  ...(await orig<typeof import("../../../src/modules/game-servers/infrastructure/catalogues/game-mods")>()),
  loadModEnv: async () => h.modEnv,
}));
vi.mock("../../../src/modules/game-servers/infrastructure/containers/game-files", async (orig) => ({
  ...(await orig<typeof import("../../../src/modules/game-servers/infrastructure/containers/game-files")>()),
  ensureHelper: async (_row: unknown, opts: any) => {
    did("helper", opts.name, opts.readOnly ? "ro" : "rw", opts.volumes);
    return {
      exec: async ({ Cmd }: any) => {
        did("tar", Cmd);
        return {
          start: async () => Readable.from([Buffer.from(h.tar.output)]),
          inspect: async () => ({ ExitCode: h.tar.code }),
        };
      },
      putArchive: async (stream: Readable, to: unknown) => {
        const chunks: Buffer[] = [];
        for await (const chunk of stream) chunks.push(chunk as Buffer);
        did("unpack", Buffer.concat(chunks).toString(), to);
      },
      remove: async () => did("helper gone"),
    };
  },
  execIn: async (_helper: unknown, cmd: string[]) => {
    did("in helper", cmd.join(" "));
    const [, exitCode = 0] =
      Object.entries(h.exits).find(([start]) => cmd.join(" ").startsWith(start)) ?? [];
    return { exitCode, stdout: "", stderr: exitCode ? "no way" : "" };
  },
}));
vi.mock("../../../src/modules/game-servers/infrastructure/containers/game-server", async (orig) => ({
  ...(await orig<typeof import("../../../src/modules/game-servers/infrastructure/containers/game-server")>()),
  get GAME_BACKUP_ROOT() {
    return h.root;
  },
  gameBackupDir: (id: string) => path.join(h.root, id),
  startGameServer: async () => did("start"),
  stopContainerGracefully: async () => did("stop"),
  recreateGameServer: async (row: any, next: any = row, mods = "applied") =>
    did("recreate", next.spec.image, mods),
  provisionGameContainer: async (row: any) => did("provision", row.config),
}));

let db: DB;
let close: () => Promise<void>;
let id: string;

const SPEC = {
  id: "craft",
  name: "Craft",
  version: "1",
  description: "d",
  contract: 1,
  image: "ghcr.io/x/craft:1",
  ports: [{ name: "game", protocol: "udp", container: 1000, defaultHost: 1000 }],
  variables: [{ key: "seed", label: "Seed", type: "string", editable: false, default: "a" }],
  env: {},
  volumes: [
    { name: "data", path: "/data", primary: true, backup: { include: ["world", "ops.json"] } },
    { name: "server", path: "/server", backup: false },
  ],
  console: { method: "stdin" },
  stop: { timeoutSec: 60 },
  backup: { preCommands: ["save-off", "save"], postCommands: ["save-on"], settleSeconds: 0 },
  world: { volume: "data", paths: ["world"], variables: ["seed"] },
  resources: { memoryMb: { min: 512, recommended: 1024 } },
};

const startWorker = async () => {
  const { startGameBackupWorker } = await import("../../../src/modules/game-servers/game-servers.module");
  startGameBackupWorker();
};

beforeAll(async () => {
  h.root = fs.mkdtempSync(path.join(tmpdir(), "dk-games-"));
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  await startWorker();
}, 60_000);
afterAll(async () => {
  await close?.();
  fs.rmSync(h.root, { recursive: true, force: true });
});

beforeEach(async () => {
  await db.delete(projects);
  const [project] = await db.insert(projects).values({ name: "p" }).returning();
  const parsed = gameSpecSchema.safeParse(SPEC);
  const [server] = await db
    .insert(gameServers)
    .values({
      projectId: project!.id,
      name: "mc",
      gameId: "craft",
      gameName: "Craft",
      specVersion: "1",
      spec: (parsed.success ? parsed.data : SPEC) as any,
      image: SPEC.image,
      memoryMb: 1024,
      containerId: "c1",
      status: "running",
      config: { seed: "old" },
      backupRetention: 2,
    })
    .returning();
  id = server!.id;
  h.calls = [];
  h.fail = {};
  h.exits = {};
  h.running = true;
  h.tar = { code: 0, output: "ARCHIVE" };
  h.games = {};
  h.modEnv = { env: {}, secretKeys: [] };
  h.jobs = [];
});

const server = async () =>
  (await db.query.gameServers.findFirst({ where: eq(gameServers.id, id) }))!;
const backups = () => db.select().from(gameServerBackups).orderBy(asc(gameServerBackups.startedAt));
const addBackup = async (values: object = {}) => {
  const [backup] = await db
    .insert(gameServerBackups)
    .values({ gameServerId: id, filename: "", status: "queued", trigger: "manual", ...values })
    .returning();
  return backup!.id;
};
const stored = async (name: string, content = name, minute = 0) => {
  fs.mkdirSync(path.join(h.root, id), { recursive: true });
  fs.writeFileSync(path.join(h.root, id, name), content);
  const startedAt = new Date(Date.UTC(2026, 0, 1, 0, minute));
  return addBackup({ filename: name, status: "success", startedAt });
};
const files = () =>
  fs.existsSync(path.join(h.root, id)) ? fs.readdirSync(path.join(h.root, id)).sort() : [];
const fire = (name: string, data: object = {}) =>
  h.process({ name, data: { gameServerId: id, ...data } }).then(
    () => "ok",
    (err: Error) => err.message,
  );
/** What it did to containers. When people are told is not part of the order. */
const effects = () => h.calls.filter(([name]) => name !== "notify");
const missing = "00000000-0000-4000-8000-000000000000";
const what = () => h.calls.map(([name]) => name);
const HELPER = ["helper", "dk-gs-mc_backup", "ro", ["data"]];

it("takes one job at a time", () => {
  expect(h.options).toMatchObject({ queue: "game-backup", concurrency: 1 });
});

it("lets go of a server deleted meanwhile", async () => {
  const gameServerId = "00000000-0000-4000-8000-000000000000";
  for (const name of ["backup", "restore", "apply-mods", "update-image", "regenerate-world"]) {
    expect(await fire(name, { gameServerId })).toBe("ok");
  }
  expect(h.calls).toEqual([]);
});

describe("a backup", () => {
  it("archives what there is, with the game told to hold still", async () => {
    h.exits = { "test -e /mnt/data/ops.json": 1 };
    const backupId = await addBackup();
    expect(await fire("backup", { backupId, trigger: "manual" })).toBe("ok");
    expect(effects()).toEqual([
      ["console", "save-off"],
      ["console", "save"],
      HELPER,
      ["in helper", "test -e /mnt/data/world"],
      ["in helper", "test -e /mnt/data/ops.json"],
      ["tar", ["tar", "-czf", "-", "-C", "/mnt", "--", "data/world"]],
      ["helper gone"],
      ["console", "save-on"],
    ]);
    expect(h.calls).toContainEqual(["notify", "backup.completed", "Backup completed: mc"]);
    const [backup] = await backups();
    expect(backup).toMatchObject({
      id: backupId,
      status: "success",
      sizeBytes: 7,
      error: null,
      finishedAt: expect.any(Date),
    });
    expect(backup!.filename).toMatch(/^\d{4}-\d\d-\d\dT[\d-]+Z\.tar\.gz$/);
    expect(files()).toEqual([backup!.filename]);
    expect(fs.readFileSync(path.join(h.root, id, backup!.filename), "utf8")).toBe("ARCHIVE");
    expect((await server()).status).toBe("running");
  });

  it("asked for by the schedule makes its own record", async () => {
    h.running = false;
    expect(await fire("backup", { trigger: "schedule" })).toBe("ok");
    expect(await backups()).toMatchObject([{ status: "success", trigger: "schedule" }]);
    expect(what()).not.toContain("console");
  });

  it("goes on if the console does not answer", async () => {
    h.fail = { console: new Error("timeout") };
    expect(await fire("backup", { trigger: "schedule" })).toBe("ok");
    expect(what().filter((name) => name === "console")).toHaveLength(3);
  });

  it("that fails leaves no file, and says why", async () => {
    h.tar = { code: 2, output: "half" };
    expect(await fire("backup", { backupId: await addBackup(), trigger: "manual" })).toMatch(
      /^tar failed \(2\)/,
    );
    expect(await backups()).toMatchObject([
      {
        status: "failed",
        error: expect.stringMatching(/^tar failed/),
        finishedAt: expect.any(Date),
      },
    ]);
    expect(files()).toEqual([]);
    expect(h.calls).toContainEqual(["notify", "backup.failed", "Backup failed: mc"]);
    expect(effects().slice(-2)).toEqual([["helper gone"], ["console", "save-on"]]);

    h.exits = { "test -e": 1 };
    expect(await fire("backup", { trigger: "schedule" })).toBe(
      "Nothing to back up yet: the server has not written its world",
    );
  });

  it("makes room for itself among the good ones", async () => {
    await stored("a", "a", 1);
    await stored("b", "b", 2);
    const failedLongAgo = { status: "failed", startedAt: new Date("2020-01-01") };
    await addBackup(failedLongAgo);
    const recent = await addBackup({ status: "failed" });
    await fire("backup", { trigger: "schedule" });
    const left = await backups();
    expect(left.map((b) => b.status).sort()).toEqual(["failed", "success", "success"]);
    expect(left.some((b) => b.id === recent)).toBe(true);
    expect(files()).toHaveLength(2);
    expect(files()).not.toContain("a");
  });
});

describe("a restore", () => {
  it("puts the files back in place of what there was", async () => {
    const backupId = await stored("a", "OLD WORLD");
    expect(await fire("restore", { backupId })).toBe("ok");
    expect(h.calls).toEqual([
      ["stop"],
      ["helper", "dk-gs-mc_restore", "rw", ["data"]],
      ["in helper", "rm -rf -- /mnt/data/world"],
      ["in helper", "rm -rf -- /mnt/data/ops.json"],
      ["unpack", "OLD WORLD", { path: "/mnt" }],
      ["helper gone"],
      ["start"],
    ]);
  });

  it("empties a volume that is backed up whole", async () => {
    const { spec } = await server();
    spec.volumes[0]!.backup = { include: ["."] };
    await db.update(gameServers).set({ spec });
    await fire("restore", { backupId: await stored("a") });
    expect(h.calls).toContainEqual(["in helper", "find /mnt/data -mindepth 1 -delete"]);
  });

  it("leaves a stopped server stopped", async () => {
    h.running = false;
    await fire("restore", { backupId: await stored("a") });
    expect(what()).not.toContain("start");
    expect((await server()).status).toBe("stopped");
  });

  it("touches nothing without its file, and leaves the server in error", async () => {
    const lost = await addBackup({ status: "success", filename: "lost" });
    for (const [backupId, reason] of [
      [await addBackup({ status: "failed" }), /Backup not found/],
      [lost, /ENOENT/],
    ] as const) {
      expect(await fire("restore", { backupId })).toMatch(reason);
      expect(h.calls).toEqual([]);
      expect(await server()).toMatchObject({
        status: "error",
        statusMessage: expect.stringMatching(/^Restore failed: /),
      });
    }
  });

  it("touches nothing if its safety backup failed", async () => {
    const backupId = await stored("a", "OLD WORLD");
    const bad = await addBackup({ status: "failed", error: "disk full" });
    for (const running of [true, false]) {
      h.running = running;
      await db.update(gameServers).set({ status: "restoring" });
      expect(await fire("restore", { backupId, safetyBackupId: bad })).toBe(
        "The safety backup failed, so nothing was restored: disk full",
      );
      // It is free again, as it was, and says why.
      expect(await server()).toMatchObject({
        status: running ? "running" : "stopped",
        statusMessage: "The safety backup failed, so nothing was restored: disk full",
      });
    }
    expect(await fire("restore", { backupId, safetyBackupId: missing })).toBe(
      "The safety backup is missing",
    );
    expect(h.calls).toEqual([]);

    // With no world yet there was nothing to save.
    const empty = await addBackup({ status: "failed", error: "Nothing to back up yet: x" });
    expect(await fire("restore", { backupId, safetyBackupId: empty })).toBe("ok");
    expect(await fire("restore", { backupId, safetyBackupId: await stored("b") })).toBe("ok");
  });

  it("does not start a server whose files it could not put back", async () => {
    h.fail = { unpack: new Error("disk full") };
    expect(await fire("restore", { backupId: await stored("a") })).toBe("disk full");
    expect(what()).not.toContain("start");
    expect(what().at(-1)).toBe("helper gone");
    expect((await server()).statusMessage).toBe("Restore failed: disk full");
  });
});

describe("applying mods", () => {
  const MODS = { sources: [{ source: "modrinth", env: "DK_MODS_MODRINTH" }], modpacks: [] };
  beforeEach(async () => {
    const { spec } = await server();
    await db.update(gameServers).set({
      spec: { ...spec, mods: MODS } as any,
      appliedModEnv: { DK_MODS_MODRINTH: "a:1,b:1" },
    });
  });

  it("rebuilds with the list as it is now", async () => {
    h.modEnv.env = { DK_MODS_MODRINTH: "a:1,b:1,c:1" };
    expect(await fire("apply-mods")).toBe("ok");
    expect(h.calls).toEqual([["recreate", SPEC.image, "current"]]);
  });

  it("takes no mod away without a good backup", async () => {
    h.modEnv.env = { DK_MODS_MODRINTH: "a:1" };
    expect(await fire("apply-mods")).toMatch(/remove mods or change the modpack/);
    const bad = await addBackup({ status: "failed", error: "disk full" });
    expect(await fire("apply-mods", { backupId: bad })).toMatch(/not applied: disk full$/);
    expect(h.calls).toEqual([]);
    expect(await server()).toMatchObject({
      status: "running",
      statusMessage: expect.stringMatching(/disk full/),
    });
    expect(await fire("apply-mods", { backupId: await stored("a") })).toBe("ok");
    const empty = await addBackup({ status: "failed", error: "Nothing to back up yet: x" });
    expect(await fire("apply-mods", { backupId: empty })).toBe("ok");
  });

  it("says why it could not", async () => {
    h.modEnv.env = { DK_MODS_MODRINTH: "a:1,b:1" };
    h.fail = { recreate: new Error("no memory") };
    expect(await fire("apply-mods")).toBe("no memory");
    expect(await server()).toMatchObject({
      status: "error",
      statusMessage: "Applying mods failed: no memory",
    });
  });
});

describe("updating the image", () => {
  it("pulls before it stops anything", async () => {
    h.games = { craft: { contract: 1, image: "ghcr.io/x/craft:2" } };
    expect(await fire("update-image")).toBe("ok");
    expect(h.calls).toEqual([
      ["pull", "ghcr.io/x/craft:2"],
      ["recreate", "ghcr.io/x/craft:2", "applied"],
    ]);
    expect((await server()).spec.image).toBe("ghcr.io/x/craft:2");
  });

  it("pulls the same tag again if the game did not move", async () => {
    expect(await fire("update-image")).toBe("ok");
    expect(h.calls[0]).toEqual(["pull", SPEC.image]);
    expect(h.calls[1]).toEqual(["recreate", SPEC.image, "applied"]);
  });

  it("leaves everything as it was if it cannot", async () => {
    h.games = { craft: { contract: 1, image: "ghcr.io/x/craft:2" } };
    const bad = await addBackup({ status: "failed", error: "disk full" });
    expect(await fire("update-image", { backupId: bad })).toMatch(/not updated: disk full$/);
    expect(h.calls).toEqual([]);
    h.fail = { pull: new Error("registry down") };
    h.running = false;
    expect(await fire("update-image")).toBe("Could not pull the new image: registry down");
    expect(await server()).toMatchObject({
      status: "stopped",
      statusMessage: "Could not pull the new image: registry down",
      spec: { image: SPEC.image },
    });
  });

  it("builds nothing before the first start", async () => {
    await db.update(gameServers).set({ containerId: null, status: "provisioning" });
    expect(await fire("update-image")).toBe("ok");
    expect(what()).toEqual(["pull"]);
    expect((await server()).status).toBe("idle");
  });
});

describe("regenerating the world", () => {
  const regenerate = async (backupId?: string) =>
    fire("regenerate-world", {
      backupId: backupId ?? (await stored("a")),
      values: { seed: "new" },
    });

  it("deletes it, then builds the server with the new values", async () => {
    expect(await regenerate()).toBe("ok");
    expect(h.calls).toEqual([
      ["stop"],
      ["helper", "dk-gs-mc_world", "rw", ["data"]],
      ["in helper", "test -d /mnt/data/world"],
      ["in helper", "find /mnt/data/world -mindepth 1 -delete"],
      ["helper gone"],
      ["provision", { seed: "new" }],
    ]);
    expect((await server()).config).toEqual({ seed: "new" });
  });

  it("never without a good backup", async () => {
    const bad = await addBackup({ status: "failed", error: "disk full" });
    expect(await regenerate(bad)).toMatch(/not deleted: disk full$/);
    expect(await regenerate("00000000-0000-4000-8000-000000000000")).toBe(
      "The safety backup is missing",
    );
    expect(h.calls).toEqual([]);
    expect(await server()).toMatchObject({ status: "running", config: { seed: "old" } });
  });

  it("keeps the old values if the world could not be deleted", async () => {
    h.exits = { find: 1 };
    expect(await regenerate()).toBe("Could not clear world: no way");
    expect(what()).not.toContain("provision");
    expect(await server()).toMatchObject({
      status: "error",
      statusMessage: "Regenerating the world failed: Could not clear world: no way",
      config: { seed: "old" },
    });
  });
});

it("does not push out the backup that is about to be restored", async () => {
  await db.update(gameServers).set({ status: "restoring", backupRetention: 1 });
  const old = await stored("old", "OLD WORLD", 1);
  await fire("backup", { backupId: await addBackup(), trigger: "pre-restore" });
  expect(files()).toHaveLength(2);
  expect(await fire("restore", { backupId: old })).toBe("ok");
  expect(h.calls).toContainEqual(["unpack", "OLD WORLD", { path: "/mnt" }]);
  // `start` is faked, so the status is still the job's own: the limit waits.
  await db.update(gameServers).set({ status: "running" });
  await fire("backup", { trigger: "schedule" });
  expect(files()).toHaveLength(1);
});

it("frees, when it starts, the servers whose job is gone", async () => {
  const add = async (name: string, status: string) => {
    const { id: _, ...rest } = await server();
    const [copy] = await db
      .insert(gameServers)
      .values({ ...rest, name, status })
      .returning();
    return copy!.id;
  };
  const queued = await add("queued", "restoring");
  const onlyBackup = await add("only-backup", "restoring");
  const lost = await add("lost", "regenerating");
  const building = await add("building", "provisioning");
  h.jobs = [
    { name: "restore", data: { gameServerId: queued } },
    { name: "backup", data: { gameServerId: onlyBackup } },
  ];
  await startWorker();
  const statusOf = async (one: string) =>
    (await db.query.gameServers.findFirst({ where: eq(gameServers.id, one) }))!.status;
  await vi.waitFor(async () => expect(await statusOf(lost)).toBe("error"));
  expect(await statusOf(onlyBackup)).toBe("error");
  expect(await statusOf(queued)).toBe("restoring");
  expect(await statusOf(building)).toBe("provisioning");
});

it("frees a server whose job died", async () => {
  await db.update(gameServers).set({ status: "restoring" });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  h.failed({ name: "restore", id: "1" }, new Error("stalled"));
  await vi.waitFor(async () => expect((await server()).status).toBe("error"));
  log.mockRestore();
  expect((await server()).statusMessage).toBe(
    "Restoring the backup was interrupted; the world may be incomplete",
  );
});
