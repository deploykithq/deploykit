import * as fs from "fs";
import { asc, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { gameSpecSchema } from "@deploykit/shared";

import {
  auditLogs,
  gameServerBackups,
  gameServerMods,
  gameServerPorts,
  gameServers,
  projectMembers,
  projects,
  servers,
  users,
} from "../../../src/db/schema/index";

import type { GameSpecT } from "@deploykit/shared";
import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `gameServer.*` promises its clients, checked through the real appRouter
 * on a real database. Written against the routers as they were before the
 * module existed, so it knows nothing of its layers: only Docker, Redis, the
 * catalogues, the console and the file helper are faked.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  return {
    db: undefined as any,
    /** Every effect outside the database, as [what, ...arguments]. */
    calls: [] as unknown[][],
    /** Containers on the daemon, by id and by name. */
    containers: new Map<string, any>(),
    fail: {} as Record<string, unknown>,
    games: {} as Record<string, unknown>,
    limited: new Set<string>(),
    limits: [] as unknown[][],
    settings: {} as Record<string, string>,
    digest: "sha256:old",
    /** Mod catalogue projects by id. */
    projects: {} as Record<string, any>,
    requires: {} as Record<string, string[] | null>,
    searches: [] as unknown[][],
  };
});

const did = (what: string, ...args: unknown[]) => {
  h.calls.push([what, ...args]);
  if (h.fail[what]) throw h.fail[what];
};

vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/shared/infrastructure/redis/redis", () => ({
  redis: {},
  isRateLimited: async (key: string, max: number, windowMs: number) => {
    h.limits.push([key, max, windowMs]);
    return h.limited.has(key.split(":")[0]!);
  },
}));
vi.mock("../../../src/shared/infrastructure/queue/job-queue", () => ({
  createQueue: (name: string) =>
    ({ "game-backup": {
    add: async (name: string, data: unknown) => did("queue", name, data),
    upsertJobScheduler: async (id: string, repeat: unknown, job: unknown) =>
      did("schedule", id, repeat, job),
    removeJobScheduler: async (id: string) => did("unschedule", id),
  } })[name] ?? {},
}));
vi.mock("../../../src/shared/infrastructure/docker/docker-daemon", async (orig) => ({
  ...(await orig<typeof import("../../../src/shared/infrastructure/docker/docker-daemon")>()),
  docker: {
    listContainers: async ({ filters }: any = {}) => {
      const label = filters?.label?.[0]?.split("=");
      return [...new Set(h.containers.values())].filter(
        (c) => !label || c.Labels?.[label[0]] === label[1],
      );
    },
    getContainer: (id: string) => ({
      inspect: async () => {
        const c = h.containers.get(id);
        if (!c) throw Object.assign(new Error("no such container"), { statusCode: 404 });
        return { State: { Running: c.running }, Config: { Labels: c.Labels }, Image: "sha256:i" };
      },
      start: async () => did("start", id),
      stop: async (options: unknown) => did("stop", id, options),
      remove: async () => did("remove", id),
      update: async () => {},
    }),
    getImage: () => ({
      inspect: async () => ({ RepoDigests: ["img@sha256:old"] }),
      distribution: async () => ({ Descriptor: { digest: h.digest } }),
    }),
    getVolume: (name: string) => ({ remove: async () => did("remove volume", name) }),
  },
}));
vi.mock("../../../src/shared/infrastructure/docker/docker-for-server", () => ({
  getDockerForServer: async (id?: string | null) => ({
    isRemote: !!id,
    docker: {
      createAndStart: async (options: any) => {
        did("create container", options);
        h.containers.set("new", { Id: "new", running: true, Labels: options.labels });
        return "new";
      },
      getStats: async (container: string) => {
        did("stats", container);
        return { cpu: 1 };
      },
    },
  }),
}));
vi.mock("../../../src/modules/game-servers/infrastructure/containers/game-console", async (orig) => ({
  ...(await orig<typeof import("../../../src/modules/game-servers/infrastructure/containers/game-console")>()),
  sendConsoleCommand: async (row: any, command: string) => {
    did("console", row.containerId, command);
    return "reply";
  },
}));
vi.mock("../../../src/modules/game-servers/infrastructure/containers/game-files", async (orig) => ({
  ...(await orig<typeof import("../../../src/modules/game-servers/infrastructure/containers/game-files")>()),
  listFiles: async (row: any, ...args: unknown[]) => {
    did("list files", row.id, ...args);
    return {
      entries: [
        { name: "a.jar", type: "file", size: 1 },
        { name: "sub", type: "directory", size: 0 },
      ],
      truncated: false,
    };
  },
  readFile: async (row: any, ...args: unknown[]) => {
    did("read file", row.id, ...args);
    return { content: "x", size: 1 };
  },
  writeFile: async (row: any, ...args: unknown[]) => {
    did("write file", row.id, ...args);
    return { size: 7 };
  },
  makeDirectory: async (row: any, ...args: unknown[]) => did("mkdir", row.id, ...args),
  deletePath: async (row: any, ...args: unknown[]) => did("delete path", row.id, ...args),
  renamePath: async (row: any, ...args: unknown[]) => did("rename", row.id, ...args),
}));
vi.mock("../../../src/modules/game-servers/infrastructure/catalogues/game-catalog", () => ({
  listGames: async () => ({ games: [{ id: "craft", name: "Craft" }], source: "remote" }),
  getGame: async (id: string) => h.games[id] ?? null,
  refreshGameCatalog: async () => {
    did("refresh catalogue");
    return { cleared: 3 };
  },
}));
vi.mock("../../../src/modules/game-servers/infrastructure/runtime/instance-settings", () => ({
  getSetting: async (key: string) => h.settings[key] ?? null,
}));
vi.mock("../../../src/modules/game-servers/infrastructure/catalogues/mod-sources/index", async (orig) => {
  const real = await orig<typeof import("../../../src/modules/game-servers/infrastructure/catalogues/mod-sources/index")>();
  const find = (id: string) => {
    if (h.fail.catalogue) throw h.fail.catalogue;
    const found = h.projects[id];
    if (!found) throw new real.ModSourceError("NOT_FOUND", `No project ${id}`);
    return found;
  };
  return {
    ...real,
    resolveVersionAlias: async () => "1.21.4",
    contextFor: async () => ({ apiKey: null }),
    adapterFor: (source: string) => ({
      id: source,
      capabilities: () => ({ search: true, install: true }),
      search: async (...args: unknown[]) => {
        h.searches.push([source, ...args.slice(0, 3)]);
        return { hits: [], total: 0, offset: 0, limit: 20 };
      },
      parseRef: (ref: string) => (ref.includes(" ") ? null : ref),
      project: async (id: string) => find(id).summary,
      versions: async (id: string, filter: unknown) => {
        h.searches.push([source, "versions", id, filter]);
        return find(id).versions;
      },
      ...(source === "steam-workshop"
        ? { requires: async (id: string) => (id in h.requires ? h.requires[id] : []) }
        : {}),
    }),
  };
});

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;
let encryption: typeof import("../../../src/shared/infrastructure/security/encryption");
let ModSourceError: typeof import("../../../src/modules/game-servers/infrastructure/catalogues/mod-sources/index").ModSourceError;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  ({ appRouter } = await import("../../../src/routers/index"));
  encryption = await import("../../../src/shared/infrastructure/security/encryption");
  ({ ModSourceError } = await import("../../../src/modules/game-servers/infrastructure/catalogues/mod-sources/index"));
}, 60_000);
afterAll(() => close?.());

const MISSING = "00000000-0000-4000-8000-000000000000";

const game = (over: Record<string, unknown> = {}): GameSpecT =>
  gameSpecSchema.parse({
    id: "craft",
    name: "Craft",
    version: "2",
    description: "A game",
    contract: 1,
    image: "ghcr.io/x/craft:1-${flavour}",
    ports: [
      { name: "game", protocol: "udp", container: 7000 },
      { name: "query", protocol: "udp", container: 7001, offsetOf: "game", offset: 1 },
    ],
    variables: [
      {
        key: "flavour",
        label: "Flavour",
        type: "select",
        default: "a",
        options: ["a", "b"].map((value) => ({ label: value, value })),
      },
      {
        key: "loader",
        label: "Loader",
        type: "select",
        default: "fabric",
        options: ["none", "fabric"].map((value) => ({ label: value, value })),
      },
      { key: "game_version", label: "Version", type: "string", default: "LATEST" },
      { key: "seed", label: "Seed", type: "string", editable: false, maxLength: 8 },
      {
        key: "password",
        label: "Password",
        type: "string",
        secret: true,
        generator: "${password:12}",
      },
      { key: "admin_key", label: "Admin key", type: "string", secret: true },
    ],
    volumes: [
      { name: "data", path: "/data", primary: true },
      { name: "server", path: "/server", backup: false },
    ],
    console: { method: "stdin" },
    stop: { timeoutSec: 30 },
    resources: { memoryMb: { min: 1024, recommended: 2048 } },
    world: { volume: "data", paths: ["world"], variables: ["seed"] },
    mods: {
      sources: [
        { source: "modrinth", env: "DK_MODS_MODRINTH" },
        {
          source: "steam-workshop",
          appId: 7,
          env: "DK_MODS_STEAM",
          enabledEnv: "DK_MODS_STEAM_ENABLED",
        },
      ],
      loader: { from: "loader", map: { fabric: { loaders: ["fabric"], kind: "mod" } } },
      gameVersion: { from: "game_version", aliases: { LATEST: "release" } },
      modpacks: [
        {
          source: "modrinth",
          env: { DK_MODPACK_SOURCE: "modrinth", DK_MODPACK_VERSION: "${dk_modpack_version}" },
        },
      ],
      directories: [{ volume: "data", path: "mods" }],
    },
    ...over,
  });

const summary = (projectId: string, over: Record<string, unknown> = {}) => ({
  source: "modrinth",
  projectId,
  slug: `slug-${projectId}`,
  name: `Mod ${projectId}`,
  summary: "",
  iconUrl: null,
  author: null,
  downloads: 0,
  url: "",
  kind: "mod",
  installable: true,
  ...over,
});
const version = (id: string, type = "release") => ({
  id,
  label: `v${id}`,
  gameVersions: ["1.21.4"],
  loaders: ["minecraft", "fabric"],
  publishedAt: "",
  type,
});

/** Global role and project role vary independently: each layer must hold alone. */
const PEOPLE = {
  outsiderViewer: ["viewer", null],
  outsiderOperator: ["operator", null],
  viewerAsViewer: ["viewer", "viewer"],
  viewerAsOperator: ["viewer", "operator"],
  viewerAsAdmin: ["viewer", "admin"],
  operatorAsViewer: ["operator", "viewer"],
  operatorAsOperator: ["operator", "operator"],
  operatorAsAdmin: ["operator", "admin"],
  globalAdmin: ["admin", null],
} as const;
type Person = keyof typeof PEOPLE;
type Who = Person | "anonymous";

const people = {} as Record<Person, UserT>;
let projectId: string;
let id: string;
let backupId: string;
let modId: string;
/** In a project nobody is a member of. */
let foreignId: string;
let foreignBackupId: string;
let foreignModId: string;

const as = (who: Who, apiToken: unknown = null) =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: apiToken as any,
  }).gameServer;
type Caller = ReturnType<typeof as>;
const operator = () => as("operatorAsOperator");

const audit = () => db.select().from(auditLogs).orderBy(asc(auditLogs.createdAt));
const lastAudit = async () => (await audit()).at(-1);
const row = async (serverId = id) =>
  (await db.select().from(gameServers).where(eq(gameServers.id, serverId)))[0]!;
const portsOf = (serverId = id) =>
  db
    .select()
    .from(gameServerPorts)
    .where(eq(gameServerPorts.gameServerId, serverId))
    .orderBy(asc(gameServerPorts.hostPort));
const modsOf = () =>
  db
    .select()
    .from(gameServerMods)
    .where(eq(gameServerMods.gameServerId, id))
    .orderBy(asc(gameServerMods.name));
const backupsOf = () =>
  db
    .select()
    .from(gameServerBackups)
    .where(eq(gameServerBackups.gameServerId, id))
    .orderBy(asc(gameServerBackups.startedAt));
const set = (values: Partial<typeof gameServers.$inferInsert>) =>
  db.update(gameServers).set(values).where(eq(gameServers.id, id));
const callsOf = (what: string) => h.calls.filter(([w]) => w === what).map((c) => c.slice(1));
const queued = () => callsOf("queue");
/** Provisioning outlives the request that asked for it. */
const provisioned = (serverId = id, status = "running") =>
  vi.waitFor(async () => expect((await row(serverId)).status).toBe(status), 5_000);
const notProvisioned = () => set({ containerId: null, status: "idle" });

/** "ok", or the tRPC error as "CODE: message". */
const outcome = async (call: Promise<unknown>): Promise<string> => {
  try {
    await call;
    return "ok";
  } catch (err: any) {
    return `${err.code}: ${err.message}`;
  }
};
const everything = async () => ({
  servers: await db.select().from(gameServers).orderBy(gameServers.id),
  ports: await db.select().from(gameServerPorts).orderBy(gameServerPorts.id),
  backups: await db.select().from(gameServerBackups).orderBy(gameServerBackups.id),
  mods: await db.select().from(gameServerMods).orderBy(gameServerMods.id),
});

let rm: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  h.calls.length = 0;
  h.limits.length = 0;
  h.searches.length = 0;
  h.limited.clear();
  h.fail = {};
  h.settings = {};
  h.digest = "sha256:old";
  h.games = { craft: game(), plain: game({ id: "plain", mods: undefined, world: undefined }) };
  h.requires = {};
  h.projects = {
    lithium: {
      summary: summary("lithium"),
      versions: [version("2b", "beta"), version("2"), version("1")],
    },
    pack: { summary: summary("pack", { kind: "modpack" }), versions: [version("9")] },
    broken: {
      summary: summary("broken", { installable: false, reason: "client only" }),
      versions: [],
    },
    old: { summary: summary("old"), versions: [] },
  };
  rm = vi.spyOn(fs.promises, "rm").mockResolvedValue(undefined);
  delete process.env.GAME_PORT_RANGE;
  process.env.PUBLIC_IP = "203.0.113.5";

  await db.execute(
    sql`truncate table users, projects, audit_logs, servers restart identity cascade`,
  );
  const [project, foreign] = await db
    .insert(projects)
    .values([{ name: "Games" }, { name: "Foreign" }])
    .returning();
  projectId = project!.id;
  await Promise.all(
    Object.entries(PEOPLE).map(async ([name, [globalRole, projectRole]]) => {
      const [user] = await db
        .insert(users)
        .values({ email: `${name}@example.com`, password: "hash", role: globalRole })
        .returning();
      people[name as Person] = user!;
      if (projectRole) {
        await db.insert(projectMembers).values({ projectId, userId: user!.id, role: projectRole });
      }
    }),
  );
  const base = {
    gameId: "craft",
    gameName: "Craft",
    specVersion: "2",
    spec: game(),
    image: "ghcr.io/x/craft:1-a",
    memoryMb: 2048,
    status: "running",
  };
  const [mine, other] = await db
    .insert(gameServers)
    .values([
      {
        ...base,
        projectId,
        name: "mine",
        config: { flavour: "a", loader: "fabric", game_version: "LATEST", seed: "old" },
        secretConfig: encryption.encryptEnvVars({ password: "s3cret", admin_key: "k3y" }),
        containerId: "c1",
        appliedModEnv: {
          DK_MODS_MODRINTH: "sodium:1",
          DK_MODS_STEAM: "",
          DK_MODS_STEAM_ENABLED: "",
        },
      },
      { ...base, projectId: foreign!.id, name: "foreign", containerId: "c2" },
    ])
    .returning();
  id = mine!.id;
  foreignId = other!.id;
  h.containers = new Map([
    ["c1", { Id: "c1", running: true, Labels: { "deploykit.service": id } }],
    ["dk-gs-mine", { Id: "c1", running: true, Labels: { "deploykit.service": id } }],
  ]);
  await db.insert(gameServerPorts).values([
    { gameServerId: id, name: "game", protocol: "udp", containerPort: 7000, hostPort: 7000 },
    { gameServerId: id, name: "query", protocol: "udp", containerPort: 7001, hostPort: 7001 },
  ]);
  const [backup, foreignBackup] = await db
    .insert(gameServerBackups)
    .values([
      {
        gameServerId: id,
        filename: "one.tar.gz",
        status: "success",
        trigger: "manual",
        startedAt: new Date("2026-01-01"),
      },
      { gameServerId: foreignId, filename: "two.tar.gz", status: "success", trigger: "manual" },
    ])
    .returning();
  backupId = backup!.id;
  foreignBackupId = foreignBackup!.id;
  const sodium = {
    source: "modrinth" as const,
    projectId: "sodium",
    name: "Sodium",
    versionId: "1",
    versionLabel: "v1",
  };
  h.projects.sodium = { summary: summary("sodium"), versions: [version("2"), version("1")] };
  const [mod, foreignMod] = await db
    .insert(gameServerMods)
    .values([
      { ...sodium, gameServerId: id },
      { ...sodium, gameServerId: foreignId },
    ])
    .returning();
  modId = mod!.id;
  foreignModId = foreignMod!.id;
});
afterEach(() => rm.mockRestore());

const UNAUTHENTICATED = "UNAUTHORIZED: Not authenticated";
const NOT_FOUND = "NOT_FOUND: Game server not found";
const NEEDS_OPERATOR = "FORBIDDEN: Operator access required for this project";
const NEEDS_ADMIN = "FORBIDDEN: Admin access required for this project";
const NEEDS_SECRETS = "FORBIDDEN: You cannot view this server's files or secrets";
const NEEDS_GLOBAL_OPERATOR = "FORBIDDEN: Operator access required";

const access = (refusals: {
  outsider: string;
  viewer?: string;
  operator?: string;
}): Record<Who, string> => ({
  anonymous: UNAUTHENTICATED,
  outsiderViewer: refusals.outsider,
  outsiderOperator: refusals.outsider,
  viewerAsViewer: refusals.viewer ?? "ok",
  operatorAsViewer: refusals.viewer ?? "ok",
  viewerAsOperator: refusals.operator ?? "ok",
  operatorAsOperator: refusals.operator ?? "ok",
  viewerAsAdmin: "ok",
  operatorAsAdmin: "ok",
  globalAdmin: "ok",
});
const everyone = access({ outsider: "ok" });
const members = access({ outsider: NOT_FOUND });
const operators = access({ outsider: NOT_FOUND, viewer: NEEDS_OPERATOR });
/** Global operator AND project operator: what they send is code the server runs. */
const coders: Record<Who, string> = {
  ...operators,
  outsiderViewer: NEEDS_GLOBAL_OPERATOR,
  viewerAsViewer: NEEDS_GLOBAL_OPERATOR,
  viewerAsOperator: NEEDS_GLOBAL_OPERATOR,
  viewerAsAdmin: NEEDS_GLOBAL_OPERATOR,
};

const file = () => ({ id, volume: "data", path: "a.txt" });

const ACCESS: Record<
  string,
  { call: (c: Caller) => Promise<unknown>; expected: Record<Who, string> }
> = {
  "catalog.list": { call: (c) => c.catalog.list(), expected: everyone },
  "catalog.byId": { call: (c) => c.catalog.byId({ id: "craft" }), expected: everyone },
  "catalog.refresh": {
    call: (c) => c.catalog.refresh(),
    expected: {
      ...access({
        outsider: "FORBIDDEN: Admin access required",
        viewer: "FORBIDDEN: Admin access required",
        operator: "FORBIDDEN: Admin access required",
      }),
      viewerAsAdmin: "FORBIDDEN: Admin access required",
      operatorAsAdmin: "FORBIDDEN: Admin access required",
    },
  },
  listByProject: {
    call: (c) => c.listByProject({ projectId }),
    expected: access({ outsider: "NOT_FOUND: Project not found" }),
  },
  byId: { call: (c) => c.byId({ id }), expected: members },
  create: {
    call: (c) =>
      c.create({
        projectId,
        name: "new",
        gameId: "craft",
        memoryMb: 2048,
        start: false,
        ports: { game: 7100 },
      }),
    expected: access({ outsider: "NOT_FOUND: Project not found", viewer: NEEDS_OPERATOR }),
  },
  update: { call: (c) => c.update({ id }), expected: operators },
  start: { call: (c) => c.start({ id }), expected: operators },
  stop: { call: (c) => c.stop({ id }), expected: operators },
  restart: { call: (c) => c.restart({ id }), expected: operators },
  delete: {
    call: (c) => c.delete({ id }),
    expected: access({ outsider: NOT_FOUND, viewer: NEEDS_ADMIN, operator: NEEDS_ADMIN }),
  },
  stats: { call: (c) => c.stats({ id }), expected: members },
  consoleSend: { call: (c) => c.consoleSend({ id, command: "say hi" }), expected: coders },
  "files.list": {
    call: (c) => c.files.list(file()),
    expected: access({ outsider: NOT_FOUND, viewer: NEEDS_SECRETS }),
  },
  "files.read": {
    call: (c) => c.files.read(file()),
    expected: access({ outsider: NOT_FOUND, viewer: NEEDS_SECRETS }),
  },
  "files.write": { call: (c) => c.files.write({ ...file(), content: "x" }), expected: coders },
  "files.mkdir": { call: (c) => c.files.mkdir({ ...file(), name: "d" }), expected: coders },
  "files.delete": { call: (c) => c.files.delete(file()), expected: coders },
  "files.rename": { call: (c) => c.files.rename({ ...file(), to: "b" }), expected: coders },
  "image.check": { call: (c) => c.image.check({ id }), expected: members },
  "image.update": {
    call: (c) => {
      h.digest = "sha256:new";
      return c.image.update({ id });
    },
    expected: coders,
  },
  "world.info": { call: (c) => c.world.info({ id }), expected: members },
  "world.regenerate": { call: (c) => c.world.regenerate({ id }), expected: coders },
  "backups.list": { call: (c) => c.backups.list({ id }), expected: members },
  "backups.create": { call: (c) => c.backups.create({ id }), expected: operators },
  "backups.restore": { call: (c) => c.backups.restore({ id, backupId }), expected: operators },
  "backups.delete": { call: (c) => c.backups.delete({ id, backupId }), expected: operators },
  "backups.updateConfig": {
    call: (c) => c.backups.updateConfig({ id, backupEnabled: false, backupRetention: 3 }),
    expected: operators,
  },
  "mods.sources": { call: (c) => c.mods.sources({ id }), expected: members },
  "mods.sourcesForGame": {
    call: (c) => c.mods.sourcesForGame({ gameId: "craft" }),
    expected: everyone,
  },
  "mods.search": { call: (c) => c.mods.search({ id, source: "modrinth" }), expected: members },
  "mods.searchModpacks": {
    call: (c) => c.mods.searchModpacks({ gameId: "craft", source: "modrinth" }),
    expected: everyone,
  },
  "mods.versions": {
    call: (c) => c.mods.versions({ id, source: "modrinth", projectId: "lithium" }),
    expected: members,
  },
  "mods.list": { call: (c) => c.mods.list({ id }), expected: members },
  "mods.checkUpdates": { call: (c) => c.mods.checkUpdates({ id }), expected: members },
  "mods.add": {
    call: (c) => c.mods.add({ id, source: "modrinth", ref: "lithium" }),
    expected: coders,
  },
  "mods.update": { call: (c) => c.mods.update({ id, modId, enabled: false }), expected: coders },
  "mods.remove": { call: (c) => c.mods.remove({ id, modId }), expected: coders },
  "mods.setModpack": { call: (c) => c.mods.setModpack({ id, modpack: null }), expected: coders },
  "mods.applyChanges": { call: (c) => c.mods.applyChanges({ id }), expected: coders },
};

describe("who may call what", () => {
  for (const [name, { call, expected }] of Object.entries(ACCESS)) {
    it.each(Object.entries(expected) as [Who, string][])(`${name} as %s`, async (who, result) => {
      const before = await everything();
      expect(await outcome(call(as(who)))).toBe(result);
      if (result === "ok") return;
      // A refusal must leave no trace.
      expect(await audit()).toEqual([]);
      expect(h.calls).toEqual([]);
      expect(await everything()).toEqual(before);
    });
  }

  it("covers every procedure of the router", () => {
    const names = Object.keys((appRouter as any)._def.procedures)
      .filter((n) => n.startsWith("gameServer."))
      .map((n) => n.slice("gameServer.".length));
    expect(Object.keys(ACCESS).sort()).toEqual(names.sort());
  });

  it("lets a read token query but not mutate", async () => {
    const c = as("globalAdmin", { id: MISSING, name: "agent", scope: "read" });
    expect(await outcome(c.byId({ id }))).toBe("ok");
    expect(await outcome(c.stop({ id }))).toBe("FORBIDDEN: This API token is read-only");
  });

  it("refuses a server that does not exist, even to a global admin", async () => {
    const c = as("globalAdmin");
    for (const call of [
      c.byId({ id: MISSING }),
      c.start({ id: MISSING }),
      c.delete({ id: MISSING }),
      c.files.list({ ...file(), id: MISSING }),
      c.world.info({ id: MISSING }),
      c.backups.list({ id: MISSING }),
      c.mods.list({ id: MISSING }),
    ]) {
      expect(await outcome(call)).toBe(NOT_FOUND);
    }
  });
});

describe("catalog", () => {
  it("lists, reads and refreshes the games", async () => {
    const c = as("globalAdmin");
    expect(await c.catalog.list()).toEqual({
      games: [{ id: "craft", name: "Craft" }],
      source: "remote",
    });
    expect(await c.catalog.byId({ id: "craft" })).toEqual(game());
    expect(await outcome(c.catalog.byId({ id: "nope" }))).toBe("NOT_FOUND: Game not found");
    expect(await c.catalog.refresh()).toEqual({ cleared: 3 });
  });
});

describe("listByProject", () => {
  it("leaves out secrets, the definition and the applied mods", async () => {
    const [server, ...rest] = await as("viewerAsViewer").listByProject({ projectId });
    expect(rest).toEqual([]);
    expect(server).toMatchObject({
      id,
      name: "mine",
      status: "running",
      ports: [{ hostPort: 7000 }, { hostPort: 7001 }],
    });
    for (const key of ["secretConfig", "spec", "appliedModEnv"])
      expect(server).not.toHaveProperty(key);
  });
});

describe("byId", () => {
  it("shows secret values only to those who may see them", async () => {
    const viewer = await as("viewerAsViewer").byId({ id });
    expect(viewer).toMatchObject({ projectRole: "viewer", canViewSecrets: false });
    expect(viewer.values).toEqual({
      flavour: "a",
      loader: "fabric",
      game_version: "LATEST",
      seed: "old",
      password: "••••••••",
      admin_key: "••••••••",
    });
    expect(JSON.stringify(viewer)).not.toContain("s3cret");

    const op = await operator().byId({ id });
    expect(op).toMatchObject({ projectRole: "operator", canViewSecrets: true });
    expect(op.values).toMatchObject({ password: "s3cret", admin_key: "k3y" });
    for (const key of ["secretConfig", "appliedModEnv"]) expect(op).not.toHaveProperty(key);
    expect(op.spec).toEqual(game());
  });

  it("tells where players connect", async () => {
    expect((await operator().byId({ id })).connect).toEqual([
      { name: "game", protocol: "udp", port: 7000, address: "203.0.113.5:7000" },
      { name: "query", protocol: "udp", port: 7001, address: "203.0.113.5:7001" },
    ]);
    delete process.env.PUBLIC_IP;
    expect((await operator().byId({ id })).connect[0]!.address).toBeNull();
  });
});

describe("create", () => {
  const input = () => ({
    projectId,
    name: "new",
    gameId: "craft",
    memoryMb: 2048,
    ports: { game: 7100 },
  });

  it("stores the server, shows its generated secrets once and starts it", async () => {
    const result = await operator().create({
      ...input(),
      values: { admin_key: "given", seed: "s" },
      cpuMillicores: 500,
    });
    expect(result).toMatchObject({ name: "new", status: "provisioning" });
    expect(Object.keys(result).sort()).toEqual(["generatedSecrets", "id", "name", "status"]);
    // Only what was generated: whoever typed the other knows it.
    expect(result.generatedSecrets).toEqual({ password: expect.stringMatching(/^.{12}$/) });

    await provisioned(result.id);
    const stored = await row(result.id);
    expect(stored).toMatchObject({
      projectId,
      serverId: null,
      gameId: "craft",
      gameName: "Craft",
      specVersion: "2",
      image: "ghcr.io/x/craft:1-a",
      config: { flavour: "a", loader: "fabric", game_version: "LATEST", seed: "s" },
      memoryMb: 2048,
      cpuMillicores: 500,
      containerId: "new",
      modpack: null,
      statusMessage: null,
      backupEnabled: false,
      backupCron: null,
      backupRetention: 7,
    });
    expect(stored.spec).toEqual(game());
    expect(encryption.decryptEnvVars(stored.secretConfig!)).toEqual({
      admin_key: "given",
      ...result.generatedSecrets,
    });
    expect(
      (await portsOf(result.id)).map((p) => [
        p.name,
        p.protocol,
        p.containerPort,
        p.hostPort,
        p.serverKey,
      ]),
    ).toEqual([
      ["game", "udp", 7000, 7100, "local"],
      ["query", "udp", 7001, 7101, "local"],
    ]);
    const [[container]] = callsOf("create container") as any;
    expect(container).toMatchObject({
      name: "dk-gs-new",
      networkName: "deploykit-games",
      labels: { "deploykit.service": result.id },
    });
    expect(container.env).toContain("DK_VAR_ADMIN_KEY=given");

    const entry = await lastAudit();
    expect(entry).toMatchObject({
      action: "game_server.create",
      resourceType: "game_server",
      resourceId: result.id,
      resourceName: "new",
      metadata: { gameId: "craft", projectId, start: true },
    });
    expect(JSON.stringify(entry)).not.toContain("given");
  });

  it("can leave it idle, without a container", async () => {
    const result = await operator().create({ ...input(), start: false });
    expect(result.status).toBe("idle");
    expect(await row(result.id)).toMatchObject({ status: "idle", containerId: null });
    expect(h.calls).toEqual([]);
  });

  it("keeps the server in error, with the reason, if Docker fails", async () => {
    h.fail["create container"] = new Error("Bind failed: port is already allocated");
    const { id: created } = await operator().create(input());
    await provisioned(created, "error");
    expect((await row(created)).statusMessage).toBe(
      "A host port of this server is taken by something outside DeployKit. Change the port in Settings.",
    );
  });

  it("starts from a modpack, which takes a global operator", async () => {
    const modpack = { source: "modrinth" as const, ref: "pack" };
    expect(await outcome(as("viewerAsOperator").create({ ...input(), modpack }))).toBe(
      "FORBIDDEN: Starting from a modpack needs the operator role",
    );
    const { id: created } = await operator().create({ ...input(), modpack, start: false });
    expect((await row(created)).modpack).toEqual({
      source: "modrinth",
      projectId: "pack",
      slug: "slug-pack",
      name: "Mod pack",
      iconUrl: null,
      versionId: "9",
      versionLabel: "v9",
      gameVersion: "1.21.4",
      loader: "fabric",
    });
    expect(
      await outcome(
        operator().create({ ...input(), name: "b", modpack: { ...modpack, ref: "lithium" } }),
      ),
    ).toBe("BAD_REQUEST: Mod lithium is not a modpack");
  });

  it.each([
    ["an unknown game", { gameId: "nope" }, "NOT_FOUND: Game not found in the catalogue"],
    ["too little memory", { memoryMb: 512 }, "BAD_REQUEST: Craft needs at least 1024 MB of memory"],
    [
      "a bad value",
      { values: { flavour: "z", what: 1 } },
      "BAD_REQUEST: what: Unknown setting; Flavour: Not one of the options",
    ],
    ["a taken name", { name: "mine" }, 'CONFLICT: A game server named "mine" already exists'],
    [
      "a taken port",
      { ports: { game: 7000 } },
      "CONFLICT: Port 7000/udp (game) is already in use; 20000 is free",
    ],
    [
      "a taken follower port",
      { ports: { game: 6999 } },
      "CONFLICT: Port 7000/udp (query) is already in use; 20001 is free",
    ],
    [
      "a reserved port",
      { ports: { game: 5432 } },
      "CONFLICT: Port 5432/udp (game) is already in use; 20000 is free",
    ],
  ])("refuses %s", async (_, change, expected) => {
    const before = await everything();
    expect(await outcome(operator().create({ ...input(), ...change }))).toBe(expected);
    expect(await everything()).toEqual(before);
    expect(await audit()).toEqual([]);
  });

  it("refuses the name of someone else's container", async () => {
    h.containers.set("dk-gs-new", { Id: "x", Labels: { "deploykit.service": "an-app" } });
    expect(await outcome(operator().create(input()))).toBe(
      'CONFLICT: A container named "dk-gs-new" already exists and belongs to another service. Rename the game server.',
    );
  });

  it("runs only on the local server", async () => {
    const [remote] = await db.insert(servers).values({ name: "r", host: "192.0.2.1" }).returning();
    expect(await outcome(operator().create({ ...input(), serverId: remote!.id }))).toBe(
      "BAD_REQUEST: Game servers run on the local server in this version",
    );
  });
});

describe("update", () => {
  it("stores the settings and rebuilds the container with them", async () => {
    h.containers.get("c1").running = true;
    expect(
      await operator().update({
        id,
        values: { flavour: "b", admin_key: "n3w", password: "" },
        ports: { game: 7200 },
        memoryMb: 4096,
        cpuMillicores: 900,
      }),
    ).toEqual({ restarted: true });
    const stored = await row();
    expect(stored).toMatchObject({
      config: { flavour: "b", loader: "fabric", game_version: "LATEST", seed: "old" },
      image: "ghcr.io/x/craft:1-b",
      memoryMb: 4096,
      cpuMillicores: 900,
      containerId: "new",
      status: "running",
    });
    // A blank secret means "keep it".
    expect(encryption.decryptEnvVars(stored.secretConfig!)).toEqual({
      password: "s3cret",
      admin_key: "n3w",
    });
    expect((await portsOf()).map((p) => [p.name, p.hostPort])).toEqual([
      ["game", 7200],
      ["query", 7201],
    ]);
    expect(callsOf("stop")).toEqual([["c1", { t: 30 }]]);
    const [[container]] = callsOf("create container") as any;
    expect(container).toMatchObject({
      image: "ghcr.io/x/craft:1-b",
      memoryMb: 4096,
      ports: [{ host: 7200 }, { host: 7201 }],
    });
    // Pending mod changes do not slip in with a settings change.
    expect(container.env).toContain("DK_MODS_MODRINTH=sodium:1");
    const entry = await lastAudit();
    expect(entry).toMatchObject({
      action: "game_server.update",
      metadata: {
        keys: ["flavour", "admin_key", "password"],
        ports: { game: 7200 },
        memoryMb: 4096,
      },
    });
    expect(JSON.stringify(entry)).not.toContain("n3w");
  });

  it("keeps a stopped server stopped, and lifts the CPU limit", async () => {
    h.containers.get("c1").running = false;
    await set({ status: "stopped", cpuMillicores: 500 });
    expect(await operator().update({ id, cpuMillicores: null })).toEqual({ restarted: false });
    expect(await row()).toMatchObject({
      status: "stopped",
      cpuMillicores: null,
      containerId: "new",
    });
    expect(callsOf("stop").at(-1)).toEqual(["new", { t: 30 }]);
  });

  it("builds nothing before the first start", async () => {
    await notProvisioned();
    expect(await operator().update({ id, memoryMb: 3000 })).toEqual({ restarted: false });
    expect(h.calls).toEqual([]);
    expect((await row()).memoryMb).toBe(3000);
  });

  it.each([
    [
      "a fixed value",
      { values: { seed: "new" } },
      "BAD_REQUEST: Seed cannot be changed after creation",
    ],
    ["too little memory", { memoryMb: 300 }, "BAD_REQUEST: Craft needs at least 1024 MB of memory"],
    [
      "a reserved port",
      { ports: { game: 80 } },
      "CONFLICT: Port 80/udp (game) is already in use; 20000 is free",
    ],
  ])("refuses %s", async (_, change, expected) => {
    const before = await everything();
    expect(await outcome(operator().update({ id, ...change }))).toBe(expected);
    expect(await everything()).toEqual(before);
    expect(h.calls).toEqual([]);
  });
});

describe("start, stop, restart", () => {
  it("starts the container it has", async () => {
    await set({ status: "error", statusMessage: "boom" });
    expect(await operator().start({ id })).toEqual({ provisioned: false });
    expect(await row()).toMatchObject({ status: "running", statusMessage: null });
    expect(callsOf("start")).toEqual([["c1"]]);
    expect(await lastAudit()).toMatchObject({ action: "game_server.start", resourceId: id });
  });

  it.each(["never built", "gone"])("builds the container if it was %s", async (why) => {
    if (why === "gone") h.fail.start = Object.assign(new Error("gone"), { statusCode: 404 });
    else await notProvisioned();
    expect(await operator().start({ id })).toEqual({ provisioned: true });
    await vi.waitFor(async () =>
      expect(await row()).toMatchObject({ status: "running", containerId: "new" }),
    );
  });

  it("stops and restarts", async () => {
    expect(await operator().stop({ id })).toEqual({ success: true });
    expect((await row()).status).toBe("stopped");
    expect(await operator().restart({ id })).toEqual({ success: true });
    expect((await row()).status).toBe("running");
    expect(h.calls.map(([what]) => what)).toEqual(["stop", "stop", "start"]);
    expect((await audit()).map((a) => a.action)).toEqual([
      "game_server.stop",
      "game_server.restart",
    ]);
  });

  it("does not say it stopped if Docker fails", async () => {
    h.fail.stop = new Error("daemon down");
    expect(await outcome(operator().stop({ id }))).toBe("INTERNAL_SERVER_ERROR: daemon down");
    expect((await row()).status).toBe("running");
    expect(await audit()).toEqual([]);
  });
});

describe("delete", () => {
  it("removes its containers and keeps its data", async () => {
    h.containers.set("helper", { Id: "helper", Labels: { "deploykit.owner": id } });
    h.containers.set("dk-gs-mine", { Id: "someone", Labels: { "deploykit.service": "an-app" } });
    expect(await as("operatorAsAdmin").delete({ id })).toEqual({ success: true });
    expect(await row()).toBeUndefined();
    expect(await portsOf()).toEqual([]);
    expect(callsOf("unschedule")).toEqual([[`gamebackup:${id}`]]);
    expect(callsOf("remove").flat().sort()).toEqual(["c1", "helper"]);
    expect(callsOf("remove volume")).toEqual([]);
    expect(rm).not.toHaveBeenCalled();
    expect(await lastAudit()).toMatchObject({
      action: "game_server.delete",
      resourceName: "mine",
      metadata: { gameId: "craft", deleteData: false },
    });
  });

  it("removes its volumes and backups if asked", async () => {
    await as("globalAdmin").delete({ id, deleteData: true });
    expect(callsOf("remove volume")).toEqual([["dk-gs-mine-data"], ["dk-gs-mine-server"]]);
    expect(rm.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      `/var/backups/deploykit/@games/${id}`,
    ]);
  });
});

describe("stats and console", () => {
  it("answers null without a container, or if Docker fails", async () => {
    expect(await operator().stats({ id })).toEqual({ cpu: 1 });
    h.fail.stats = new Error("x");
    expect(await operator().stats({ id })).toBeNull();
    await notProvisioned();
    expect(await operator().stats({ id })).toBeNull();
  });

  it("sends a command and records it, cut short", async () => {
    const command = "say " + "x".repeat(300);
    expect(await operator().consoleSend({ id, command })).toEqual({ output: "reply" });
    expect(callsOf("console")).toEqual([["c1", command]]);
    expect(h.limits).toEqual([[`game-console:${people.operatorAsOperator.id}:${id}`, 20, 10_000]]);
    expect(await lastAudit()).toMatchObject({
      action: "game_server.console_command",
      metadata: { command: command.slice(0, 200) },
    });
  });

  it("explains a console that cannot take it, and slows down who sends too many", async () => {
    const { GameConsoleError } = await import("../../../src/modules/game-servers/infrastructure/containers/game-console");
    h.fail.console = new GameConsoleError("The game server is not running");
    expect(await outcome(operator().consoleSend({ id, command: "x" }))).toBe(
      "BAD_REQUEST: The game server is not running",
    );
    h.limited.add("game-console");
    expect(await outcome(operator().consoleSend({ id, command: "x" }))).toBe(
      "TOO_MANY_REQUESTS: Too many commands. Slow down.",
    );
    expect(await audit()).toEqual([]);
  });
});

describe("files", () => {
  it("lists and reads", async () => {
    expect(await operator().files.list({ id, volume: "data", path: "mods" })).toMatchObject({
      truncated: false,
      entries: [{ name: "a.jar" }, { name: "sub" }],
    });
    expect(await operator().files.read(file())).toEqual({ content: "x", size: 1 });
    expect(h.calls).toEqual([
      ["list files", id, "data", "mods"],
      ["read file", id, "data", "a.txt"],
    ]);
    expect(await audit()).toEqual([]);
  });

  it("changes them and records what, never the content", async () => {
    const c = operator();
    expect(await c.files.write({ ...file(), content: "s3cret" })).toEqual({ size: 7 });
    expect(await c.files.mkdir({ ...file(), path: "a", name: "b" })).toEqual({ success: true });
    expect(await c.files.rename({ ...file(), to: "c" })).toEqual({ success: true });
    expect(await c.files.delete(file())).toEqual({ success: true });
    expect(h.calls).toEqual([
      ["write file", id, "data", "a.txt", "s3cret"],
      ["mkdir", id, "data", "a", "b"],
      ["rename", id, "data", "a.txt", "c"],
      ["delete path", id, "data", "a.txt"],
    ]);
    expect((await audit()).map((a) => [a.action, a.metadata])).toEqual([
      ["game_server.file_write", { volume: "data", path: "a.txt", size: 7 }],
      ["game_server.file_mkdir", { volume: "data", path: "a/b" }],
      ["game_server.file_rename", { volume: "data", from: "a.txt", to: "c" }],
      ["game_server.file_delete", { volume: "data", path: "a.txt" }],
    ]);
  });

  it.each(["BAD_REQUEST", "NOT_FOUND", "PAYLOAD_TOO_LARGE"] as const)(
    "passes on a %s",
    async (code) => {
      const { GameFilesError } = await import("../../../src/modules/game-servers/infrastructure/containers/game-files");
      h.fail["read file"] = h.fail["write file"] = new GameFilesError(code, "why");
      expect(await outcome(operator().files.read(file()))).toBe(`${code}: why`);
      expect(await outcome(operator().files.write({ ...file(), content: "" }))).toBe(
        `${code}: why`,
      );
      expect(await audit()).toEqual([]);
    },
  );
});

describe("image", () => {
  const moved = () => (h.games.craft = game({ image: "ghcr.io/x/craft:2-${flavour}" }));

  it("finds a new tag, or a new build of the same one", async () => {
    const upToDate = {
      current: "ghcr.io/x/craft:1-a",
      target: "ghcr.io/x/craft:1-a",
      specImage: null,
      newBuild: false,
      available: false,
    };
    expect(await operator().image.check({ id })).toEqual({ ...upToDate, canEdit: true });
    expect(await as("viewerAsAdmin").image.check({ id })).toMatchObject({ canEdit: false });
    h.digest = "sha256:new";
    expect(await operator().image.check({ id })).toMatchObject({ newBuild: true, available: true });
    moved();
    expect(await operator().image.check({ id })).toMatchObject({
      target: "ghcr.io/x/craft:2-a",
      specImage: "ghcr.io/x/craft:2-${flavour}",
      available: true,
    });
    expect(h.limits[0]).toEqual([`image-check:${people.operatorAsOperator.id}`, 10, 60_000]);
    h.limited.add("image-check");
    expect(await outcome(operator().image.check({ id }))).toBe(
      "TOO_MANY_REQUESTS: Too many checks, wait a minute",
    );
  });

  it("queues a safety backup, then the update", async () => {
    moved();
    expect(await operator().image.update({ id })).toEqual({ queued: true, appliesOnStart: false });
    const safety = (await backupsOf()).at(-1)!;
    const userId = people.operatorAsOperator.id;
    expect(safety).toMatchObject({
      status: "queued",
      trigger: "pre-image",
      filename: "",
      triggeredBy: userId,
    });
    expect(queued()).toEqual([
      ["backup", { gameServerId: id, backupId: safety.id, trigger: "pre-image", userId }],
      ["update-image", { gameServerId: id, backupId: safety.id }],
    ]);
    // The job decides on the image again: the definition is not touched yet.
    expect(await row()).toMatchObject({
      status: "provisioning",
      spec: { image: "ghcr.io/x/craft:1-${flavour}" },
    });
    expect(await lastAudit()).toMatchObject({
      action: "game_server.image_update",
      metadata: { from: "ghcr.io/x/craft:1-a", to: "ghcr.io/x/craft:2-a", safetyBackup: true },
    });
  });

  it("skips the backup if told to", async () => {
    moved();
    await operator().image.update({ id, safetyBackup: false });
    expect(queued()).toEqual([["update-image", { gameServerId: id, backupId: undefined }]]);
    expect(await backupsOf()).toHaveLength(1);
  });

  it("only changes the definition before the first start", async () => {
    moved();
    await notProvisioned();
    expect(await operator().image.update({ id })).toEqual({ queued: false, appliesOnStart: true });
    const stored = await row();
    expect(stored.spec).toEqual({ ...game(), image: "ghcr.io/x/craft:2-${flavour}" });
    expect(stored.status).toBe("idle");
    expect(queued()).toEqual([]);
    expect((await lastAudit())!.action).toBe("game_server.image_update");
  });

  it("refuses without an update, or while busy", async () => {
    expect(await outcome(operator().image.update({ id }))).toBe(
      "BAD_REQUEST: The image is already up to date",
    );
    for (const status of ["provisioning", "restoring", "regenerating"]) {
      await set({ status });
      expect(await outcome(operator().image.update({ id }))).toBe(
        `CONFLICT: The server is ${status}; try again when it is done`,
      );
    }
    expect(queued()).toEqual([]);
  });
});

describe("world", () => {
  it("describes the world of a game that declares one", async () => {
    expect(await as("viewerAsAdmin").world.info({ id })).toEqual({
      available: true,
      volume: "data",
      paths: ["world"],
      variables: [game().variables.find((v) => v.key === "seed")],
      values: { seed: "old" },
      canEdit: false,
    });
    await set({ gameId: "plain", spec: game({ world: undefined }) });
    expect(await operator().world.info({ id })).toEqual({
      available: false,
      reason: "This game does not declare where its world lives, so it cannot be regenerated",
      canEdit: true,
    });
    expect(await outcome(operator().world.regenerate({ id }))).toBe(
      "BAD_REQUEST: This game does not declare where its world lives, so it cannot be regenerated",
    );
  });

  it("always queues a backup before deleting it", async () => {
    expect(await operator().world.regenerate({ id, values: { seed: "new" } })).toEqual({
      queued: true,
      appliesOnStart: false,
    });
    const safety = (await backupsOf()).at(-1)!;
    const userId = people.operatorAsOperator.id;
    expect(safety).toMatchObject({
      status: "queued",
      trigger: "pre-regenerate",
      triggeredBy: userId,
    });
    expect(queued()).toEqual([
      ["backup", { gameServerId: id, backupId: safety.id, trigger: "pre-regenerate", userId }],
      ["regenerate-world", { gameServerId: id, backupId: safety.id, values: { seed: "new" } }],
    ]);
    // The new values are stored once the old world is gone.
    expect(await row()).toMatchObject({ status: "regenerating", config: { seed: "old" } });
    expect(await lastAudit()).toMatchObject({
      action: "game_server.world_regenerate",
      metadata: { keys: ["seed"] },
    });
  });

  it("only stores the values before the first start", async () => {
    await notProvisioned();
    expect(await operator().world.regenerate({ id, values: { seed: "new" } })).toEqual({
      queued: false,
      appliesOnStart: true,
    });
    expect(await row()).toMatchObject({ status: "idle", config: { flavour: "a", seed: "new" } });
    expect(queued()).toEqual([]);
  });

  it("refuses bad values, or a busy server", async () => {
    expect(
      await outcome(operator().world.regenerate({ id, values: { seed: "far too long" } })),
    ).toBe("BAD_REQUEST: Seed: At most 8 characters");
    await set({ status: "restoring" });
    expect(await outcome(operator().world.regenerate({ id }))).toBe(
      "CONFLICT: The server is restoring; try again when it is done",
    );
    expect(queued()).toEqual([]);
  });
});

describe("backups", () => {
  it("lists them newest first", async () => {
    const { id: newest } = await operator().backups.create({ id });
    expect((await as("viewerAsViewer").backups.list({ id })).map((b) => b.id)).toEqual([
      newest,
      backupId,
    ]);
  });

  it("queues one", async () => {
    const userId = people.operatorAsOperator.id;
    const backup = await operator().backups.create({ id });
    expect(backup).toEqual((await backupsOf()).at(-1));
    expect(backup).toMatchObject({
      gameServerId: id,
      status: "queued",
      trigger: "manual",
      filename: "",
      triggeredBy: userId,
    });
    expect(queued()).toEqual([
      ["backup", { gameServerId: id, backupId: backup.id, trigger: "manual", userId }],
    ]);
    expect(await lastAudit()).toMatchObject({ action: "game_server.backup", resourceId: id });
  });

  it("restores one, after a safety backup unless told not to", async () => {
    expect(await operator().backups.restore({ id, backupId })).toEqual({ success: true });
    const safety = (await backupsOf()).at(-1)!;
    expect(safety).toMatchObject({ trigger: "pre-restore", status: "queued" });
    expect(queued()).toEqual([
      [
        "backup",
        {
          gameServerId: id,
          backupId: safety.id,
          trigger: "pre-restore",
          userId: people.operatorAsOperator.id,
        },
      ],
      ["restore", { gameServerId: id, backupId, safetyBackupId: safety.id }],
    ]);
    expect(await lastAudit()).toMatchObject({
      action: "game_server.restore",
      metadata: { backupId, safetyBackup: true },
    });
    expect((await row()).status).toBe("restoring");
    await set({ status: "running" });
    h.calls.length = 0;
    await operator().backups.restore({ id, backupId, safetyBackup: false });
    expect(queued()).toEqual([["restore", { gameServerId: id, backupId }]]);
  });

  it("lets nothing touch a server whose world is being replaced", async () => {
    const o = operator();
    const attempts = {
      start: () => o.start({ id }),
      stop: () => o.stop({ id }),
      restart: () => o.restart({ id }),
      update: () => o.update({ id, memoryMb: 4096 }),
      delete: () => as("viewerAsAdmin").delete({ id }),
    };
    for (const status of ["restoring", "regenerating"]) {
      await set({ status });
      const before = await row();
      h.calls.length = 0;
      for (const [name, attempt] of Object.entries(attempts)) {
        expect([name, await outcome(attempt())]).toEqual([
          name,
          `CONFLICT: The server is ${status}; try again when it is done`,
        ]);
      }
      expect(h.calls).toEqual([]);
      expect(await row()).toEqual(before);
    }
    // One that was cut short while being built can still be started.
    await set({ status: "provisioning" });
    expect(await outcome(o.start({ id }))).not.toContain("CONFLICT");
  });

  it("restores only a good backup of its own, one at a time", async () => {
    const restore = (b: string) => outcome(operator().backups.restore({ id, backupId: b }));
    expect(await restore(foreignBackupId)).toBe("NOT_FOUND: Backup not found");
    await set({ status: "restoring" });
    expect(await restore(backupId)).toBe("CONFLICT: A restore is already running");
    await set({ status: "regenerating" });
    expect(await restore(backupId)).toBe("CONFLICT: The world is being regenerated");
    await db
      .update(gameServerBackups)
      .set({ status: "failed" })
      .where(eq(gameServerBackups.id, backupId));
    expect(await restore(backupId)).toBe("NOT_FOUND: Backup not found");
    expect(queued()).toEqual([]);
  });

  it("deletes one with its file, unless it is under way", async () => {
    const remove = (b: string) => outcome(operator().backups.delete({ id, backupId: b }));
    expect(await remove(foreignBackupId)).toBe("NOT_FOUND: Backup not found");
    const { id: waiting } = await operator().backups.create({ id });
    expect(await remove(waiting)).toBe("CONFLICT: This backup is still in progress");
    expect(rm).not.toHaveBeenCalled();
    rm.mockRejectedValue(new Error("disk"));
    expect(await remove(backupId)).toBe("ok");
    expect(String(rm.mock.calls[0]![0]).replaceAll("\\", "/")).toBe(
      `/var/backups/deploykit/@games/${id}/one.tar.gz`,
    );
    expect((await backupsOf()).map((b) => b.id)).toEqual([waiting]);
    expect(await lastAudit()).toMatchObject({
      action: "game_server.delete_backup",
      metadata: { backupId },
    });
  });

  it("schedules them", async () => {
    const c = operator();
    expect(
      await c.backups.updateConfig({
        id,
        backupEnabled: true,
        backupCron: " 0 4 * * * ",
        backupRetention: 3,
      }),
    ).toEqual({ success: true });
    expect(await row()).toMatchObject({
      backupEnabled: true,
      backupCron: "0 4 * * *",
      backupRetention: 3,
    });
    expect(callsOf("schedule")[0]).toMatchObject([
      `gamebackup:${id}`,
      { pattern: "0 4 * * *" },
      { data: { gameServerId: id, trigger: "schedule" } },
    ]);
    expect(await lastAudit()).toMatchObject({
      action: "game_server.update_backup_config",
      metadata: { backupEnabled: true, backupCron: "0 4 * * *", backupRetention: 3 },
    });
    await c.backups.updateConfig({ id, backupEnabled: false, backupRetention: 3 });
    expect(callsOf("unschedule")).toEqual([[`gamebackup:${id}`]]);
    expect((await row()).backupCron).toBeNull();
  });

  it("refuses a schedule that would never run", async () => {
    const update = (backupCron?: string) =>
      outcome(
        operator().backups.updateConfig({
          id,
          backupEnabled: true,
          backupCron,
          backupRetention: 3,
        }),
      );
    expect(await update()).toBe("BAD_REQUEST: A schedule is required");
    expect(await update("  ")).toBe("BAD_REQUEST: A schedule is required");
    expect(await update("nope")).toMatch(
      /^BAD_REQUEST: A cron expression must have exactly 5 fields/,
    );
    expect(await row()).toMatchObject({ backupEnabled: false, backupCron: null });
    expect(h.calls).toEqual([]);
  });
});

describe("mods catalogue", () => {
  const FILTER = { loaders: ["fabric"], kind: "mod", gameVersion: "1.21.4" };

  it("says what each source can do", async () => {
    const expected = [
      { id: "modrinth", search: true, install: true, modpacks: true },
      { id: "steam-workshop", search: true, install: true, modpacks: false },
    ];
    expect(await operator().mods.sources({ id })).toEqual(expected);
    expect(await operator().mods.sourcesForGame({ gameId: "craft" })).toEqual(expected);
    expect(await outcome(operator().mods.sourcesForGame({ gameId: "nope" }))).toBe(
      "NOT_FOUND: Game not found",
    );
  });

  it("searches for what fits the server", async () => {
    await operator().mods.search({ id, source: "modrinth", query: "q", offset: 20 });
    await operator().mods.search({ id, source: "modrinth", kind: "modpack" });
    await operator().mods.searchModpacks({ gameId: "craft", source: "modrinth", query: "p" });
    expect(h.searches).toEqual([
      ["modrinth", "q", FILTER, 20],
      ["modrinth", "", { ...FILTER, kind: "modpack" }, 0],
      ["modrinth", "p", { loaders: null, kind: "modpack", gameVersion: null }, 0],
    ]);
    expect(await outcome(operator().mods.search({ id, source: "curseforge" }))).toBe(
      "BAD_REQUEST: This game does not take mods from curseforge",
    );
    expect(
      await outcome(operator().mods.searchModpacks({ gameId: "craft", source: "steam-workshop" })),
    ).toBe("BAD_REQUEST: This game has no steam-workshop modpacks");
  });

  it("lists versions for a server, or all of them for a game", async () => {
    const source = "modrinth" as const;
    expect(await operator().mods.versions({ id, source, projectId: "lithium" })).toHaveLength(3);
    await operator().mods.versions({ id, source, projectId: "pack", kind: "modpack" });
    await operator().mods.versions({ gameId: "craft", source, projectId: "pack" });
    expect(h.searches.map((s) => s[3])).toEqual([FILTER, null, null]);
    expect(await outcome(operator().mods.versions({ source, projectId: "pack" }))).toBe(
      "BAD_REQUEST: id or gameId is required",
    );
    expect(
      await outcome(operator().mods.versions({ id: foreignId, source, projectId: "pack" })),
    ).toBe(NOT_FOUND);
  });

  it("limits what a user may make DeployKit ask", async () => {
    const user = people.operatorAsOperator.id;
    const c = operator();
    await c.mods.search({ id, source: "modrinth" });
    await c.mods.searchModpacks({ gameId: "craft", source: "modrinth" });
    await c.mods.versions({ id, source: "modrinth", projectId: "lithium" });
    await c.mods.checkUpdates({ id });
    expect(h.limits).toEqual([
      [`mod-search:${user}`, 30, 60_000],
      [`mod-search:${user}`, 30, 60_000],
      [`mod-versions:${user}`, 60, 60_000],
      [`mod-updates:${user}`, 6, 60_000],
    ]);
    for (const key of ["mod-search", "mod-versions", "mod-updates"]) h.limited.add(key);
    for (const call of [
      c.mods.search({ id, source: "modrinth" }),
      c.mods.searchModpacks({ gameId: "craft", source: "modrinth" }),
      c.mods.versions({ id, source: "modrinth", projectId: "lithium" }),
      c.mods.checkUpdates({ id }),
    ]) {
      expect(await outcome(call)).toBe("TOO_MANY_REQUESTS: Too many requests, wait a minute");
    }
  });

  it.each([
    ["NOT_FOUND", "NOT_FOUND"],
    ["BAD_REQUEST", "BAD_REQUEST"],
    ["UNAUTHORIZED", "PRECONDITION_FAILED"],
    ["UNAVAILABLE", "SERVICE_UNAVAILABLE"],
  ])("turns a catalogue's %s into %s", async (code, expected) => {
    h.fail.catalogue = new ModSourceError(code as any, "why");
    expect(
      await outcome(operator().mods.versions({ id, source: "modrinth", projectId: "lithium" })),
    ).toBe(`${expected}: why`);
  });
});

describe("mods.list", () => {
  it("shows the list and whether it has yet to be applied", async () => {
    const list = await operator().mods.list({ id });
    expect(list).toEqual({
      mods: await modsOf(),
      modpack: null,
      followsLatest: true,
      onDisk: [{ directory: "mods", files: ["a.jar"] }],
      pending: false,
      destructive: false,
      built: true,
      filter: { loaders: ["fabric"], kind: "mod", gameVersion: "1.21.4" },
      unsupported: null,
      canEdit: true,
    });
    await db.delete(gameServerMods).where(eq(gameServerMods.id, modId));
    expect(await operator().mods.list({ id })).toMatchObject({
      pending: true,
      destructive: true,
      followsLatest: false,
    });
  });

  it("shows no file names to a viewer, and lets no global viewer edit", async () => {
    expect((await as("operatorAsViewer").mods.list({ id })).onDisk).toEqual([]);
    expect(callsOf("list files")).toEqual([]);
    expect(await as("viewerAsAdmin").mods.list({ id })).toMatchObject({
      canEdit: false,
      onDisk: [{ directory: "mods" }],
    });
  });

  it("survives a folder it cannot read, and a server that is not built", async () => {
    h.fail["list files"] = new Error("x");
    await notProvisioned();
    expect(await operator().mods.list({ id })).toMatchObject({
      onDisk: [{ directory: "mods", files: [] }],
      built: false,
    });
  });

  it("explains settings that take no mods", async () => {
    await set({ config: { loader: "none" } });
    expect(await operator().mods.list({ id })).toMatchObject({
      filter: null,
      unsupported: "Mods need a different Loader: switch it to one of fabric in Settings",
    });
    expect(await outcome(operator().mods.search({ id, source: "modrinth" }))).toMatch(
      /^PRECONDITION_FAILED: Mods need/,
    );
  });

  it("refuses a game without mods", async () => {
    await set({ spec: game({ mods: undefined }) });
    const c = operator();
    for (const call of [
      c.mods.list({ id }),
      c.mods.search({ id, source: "modrinth" }),
      c.mods.versions({ id, source: "modrinth", projectId: "lithium" }),
      c.mods.checkUpdates({ id }),
      c.mods.add({ id, source: "modrinth", ref: "lithium" }),
      c.mods.update({ id, modId }),
      c.mods.remove({ id, modId }),
      c.mods.setModpack({ id, modpack: null }),
      c.mods.applyChanges({ id }),
    ]) {
      expect(await outcome(call)).toBe("BAD_REQUEST: This game does not support mods");
    }
    expect(await c.mods.sources({ id })).toEqual([]);
  });
});

describe("changing the mods", () => {
  it("adds the newest release, pinned", async () => {
    const { mod, required } = await operator().mods.add({ id, source: "modrinth", ref: "lithium" });
    expect(mod).toEqual((await modsOf()).find((m) => m.projectId === "lithium"));
    expect(mod).toMatchObject({
      gameServerId: id,
      source: "modrinth",
      slug: "slug-lithium",
      name: "Mod lithium",
      iconUrl: null,
      kind: "mod",
      versionId: "2",
      versionLabel: "v2",
      enabled: true,
      addedBy: people.operatorAsOperator.id,
    });
    expect(required).toEqual({ checked: true, added: [], enabled: [], skipped: [] });
    expect(await lastAudit()).toMatchObject({
      action: "game_server.mod_add",
      metadata: { source: "modrinth", projectId: "lithium", name: "Mod lithium", version: "v2" },
    });
    expect(Object.keys((await lastAudit())!.metadata as object)).toHaveLength(4);
    // Nothing is installed until it is applied.
    expect(h.calls).toEqual([]);
  });

  it("adds or enables what a Workshop item requires", async () => {
    const item = (n: string, over = {}) => ({
      summary: summary(n, { source: "steam-workshop", ...over }),
      versions: [version("latest")],
    });
    Object.assign(h.projects, {
      "10": item("10"),
      "11": item("11"),
      "12": item("12"),
      "13": item("13", { installable: false, reason: "gone" }),
    });
    h.requires = { "10": ["11", "12", "13"], "11": ["10"] };
    await db.insert(gameServerMods).values({
      gameServerId: id,
      source: "steam-workshop",
      projectId: "12",
      name: "Twelve",
      enabled: false,
    });

    const { mod, required } = await operator().mods.add({
      id,
      source: "steam-workshop",
      ref: "10",
    });
    expect(mod).toMatchObject({ projectId: "10", versionId: null, versionLabel: "vlatest" });
    expect(required).toMatchObject({
      checked: true,
      added: [{ projectId: "11" }],
      enabled: [{ projectId: "12", enabled: true }],
      skipped: [{ projectId: "13", reason: "Mod 13: gone" }],
    });
    expect((await lastAudit())!.metadata).toMatchObject({
      requiredAdded: ["Mod 11"],
      requiredEnabled: ["Twelve"],
    });
  });

  it("adds a Workshop item even if it cannot tell what it requires", async () => {
    h.projects["10"] = {
      summary: summary("10", { source: "steam-workshop" }),
      versions: [version("latest")],
    };
    h.requires = { "10": null };
    const { required } = await operator().mods.add({ id, source: "steam-workshop", ref: "10" });
    expect(required).toEqual({
      checked: false,
      reason: "Checking required items needs a Steam Web API key (Settings → Game mods)",
      added: [],
      enabled: [],
      skipped: [],
    });
  });

  it.each([
    ["one it has", { ref: "sodium" }, "CONFLICT: Mod sodium is already on this server"],
    [
      "a modpack",
      { ref: "pack" },
      "BAD_REQUEST: Mod pack is a modpack: choose it as the server's modpack instead",
    ],
    ["what is not a link", { ref: "not a ref" }, "BAD_REQUEST: That is not a modrinth link or id"],
    ["what does not exist", { ref: "ghost" }, "NOT_FOUND: No project ghost"],
    ["what cannot be installed", { ref: "broken" }, "BAD_REQUEST: Mod broken: client only"],
    [
      "what has no version for it",
      { ref: "old" },
      "BAD_REQUEST: No version of Mod old works with fabric 1.21.4",
    ],
    [
      "a version that does not fit",
      { ref: "lithium", versionId: "77" },
      "BAD_REQUEST: That version of Mod lithium does not fit this server",
    ],
  ])("refuses %s", async (_, input, expected) => {
    expect(await outcome(operator().mods.add({ id, source: "modrinth", ...input }))).toBe(expected);
    expect(await modsOf()).toHaveLength(1);
    expect(await audit()).toEqual([]);
  });

  it("enables, disables and moves a mod to another version", async () => {
    expect(
      await operator().mods.update({ id, modId, enabled: false, versionId: "2" }),
    ).toMatchObject({ id: modId, enabled: false, versionId: "2", versionLabel: "v2" });
    expect(await modsOf()).toMatchObject([{ enabled: false, versionId: "2", versionLabel: "v2" }]);
    expect(await lastAudit()).toMatchObject({
      action: "game_server.mod_update",
      metadata: { name: "Sodium", enabled: false, version: "v2" },
    });
    expect(await outcome(operator().mods.update({ id, modId, versionId: "77" }))).toBe(
      "BAD_REQUEST: That version of Sodium does not fit this server",
    );
  });

  it("does not pin a Workshop item", async () => {
    const [item] = await db
      .insert(gameServerMods)
      .values({ gameServerId: id, source: "steam-workshop", projectId: "12", name: "Twelve" })
      .returning();
    expect(await operator().mods.update({ id, modId: item!.id, versionId: "5" })).toMatchObject({
      versionId: null,
    });
  });

  it("removes a mod", async () => {
    expect(await operator().mods.remove({ id, modId })).toEqual({ ok: true });
    expect(await modsOf()).toEqual([]);
    expect(await lastAudit()).toMatchObject({
      action: "game_server.mod_remove",
      metadata: { name: "Sodium", source: "modrinth" },
    });
  });

  it("does not touch another server's mods", async () => {
    expect(await outcome(operator().mods.update({ id, modId: foreignModId, enabled: false }))).toBe(
      "NOT_FOUND: Mod not found",
    );
    expect(await outcome(operator().mods.remove({ id, modId: foreignModId }))).toBe(
      "NOT_FOUND: Mod not found",
    );
  });

  it("says which pinned mods have a newer version", async () => {
    await db.insert(gameServerMods).values({
      gameServerId: id,
      source: "modrinth",
      projectId: "ghost",
      name: "Gone",
      versionId: "1",
    });
    expect(await as("viewerAsViewer").mods.checkUpdates({ id })).toEqual([
      { modId, versionId: "2", label: "v2" },
    ]);
  });

  it("chooses the modpack, or none", async () => {
    const pack = await operator().mods.setModpack({
      id,
      modpack: { source: "modrinth", ref: "pack" },
    });
    expect(pack).toMatchObject({ projectId: "pack", versionId: "9", loader: "fabric" });
    expect((await row()).modpack).toEqual(pack);
    expect((await lastAudit())!.metadata).toEqual({ modpack: "Mod pack v9" });
    // From now on it decides what fits.
    expect(await operator().mods.list({ id })).toMatchObject({
      followsLatest: false,
      modpack: pack,
    });
    expect(await operator().mods.setModpack({ id, modpack: null })).toBeNull();
    expect((await row()).modpack).toBeNull();
    expect((await lastAudit())!.metadata).toEqual({ modpack: null });
  });
});

describe("mods.applyChanges", () => {
  const add = () =>
    db.insert(gameServerMods).values({
      gameServerId: id,
      source: "modrinth",
      projectId: "lithium",
      name: "L",
      versionId: "2",
    });

  it("rebuilds the server, with a backup only if asked", async () => {
    await add();
    expect(await operator().mods.applyChanges({ id })).toEqual({
      queued: true,
      safetyBackup: false,
      appliesOnStart: false,
    });
    expect(queued()).toEqual([["apply-mods", { gameServerId: id, backupId: undefined }]]);
    expect(await lastAudit()).toMatchObject({
      action: "game_server.mods_apply",
      metadata: { safetyBackup: false, forced: false },
    });
    expect(await operator().mods.applyChanges({ id, safetyBackup: true })).toMatchObject({
      safetyBackup: true,
    });
  });

  it("forces the backup when mods go away", async () => {
    await operator().mods.remove({ id, modId });
    expect(await operator().mods.applyChanges({ id, safetyBackup: false })).toMatchObject({
      safetyBackup: true,
    });
    const safety = (await backupsOf()).at(-1)!;
    expect(safety).toMatchObject({ trigger: "pre-mods", status: "queued" });
    expect(queued()).toEqual([
      [
        "backup",
        {
          gameServerId: id,
          backupId: safety.id,
          trigger: "pre-mods",
          userId: people.operatorAsOperator.id,
        },
      ],
      ["apply-mods", { gameServerId: id, backupId: safety.id }],
    ]);
    expect((await lastAudit())!.metadata).toEqual({ safetyBackup: true, forced: true });
  });

  it("waits for the first start, and for a busy server", async () => {
    await notProvisioned();
    expect(await operator().mods.applyChanges({ id })).toEqual({
      queued: false,
      safetyBackup: false,
      appliesOnStart: true,
    });
    expect(await audit()).toEqual([]);
    await set({ status: "restoring" });
    expect(await outcome(operator().mods.applyChanges({ id }))).toBe(
      "CONFLICT: The server is restoring; try again when it is done",
    );
    expect(queued()).toEqual([]);
  });
});
