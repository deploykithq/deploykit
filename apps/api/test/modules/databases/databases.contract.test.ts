import { eq, sql } from "drizzle-orm";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  auditLogs,
  databases,
  projectMembers,
  projects,
  servers,
  users,
} from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `database.*` promises its clients, checked through the real appRouter
 * on a real database. Written against the router as it was before the module
 * existed, so it knows nothing of its layers.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  return {
    db: undefined as any,
    /** Stands for "/var" on the server. */
    var: "",
    /** Every Docker call, as [server, method, ...arguments]. */
    docker: [] as unknown[][],
    answers: {} as Record<string, (...args: any[]) => unknown>,
    queued: vi.fn(),
    schedule: vi.fn(),
    unschedule: vi.fn(),
  };
});

vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/shared/infrastructure/redis/redis", () => ({
  redis: {},
  isRateLimited: vi.fn(async () => false),
}));
vi.mock("../../../src/shared/infrastructure/queue/job-queue", () => ({
  createQueue: (name: string) =>
    ({
      backup: {
        add: h.queued,
        upsertJobScheduler: h.schedule,
        removeJobScheduler: h.unschedule,
      },
    })[name] ?? {},
}));
vi.mock("../../../src/shared/infrastructure/docker/docker-for-server", () => ({
  getDockerForServer: async (serverId?: string | null) => ({
    isRemote: !!serverId,
    docker: new Proxy(
      {},
      {
        get: (_, method: string) =>
          method === "then"
            ? undefined
            : async (...args: unknown[]) => {
                h.docker.push([serverId ? "remote" : "local", method, ...args]);
                return h.answers[method]?.(...args);
              },
      },
    ),
  }),
}));
// The server is always Linux, wherever the tests run: paths under /var are
// joined as there, and land in a temporary directory.
vi.mock("path", async (orig) => {
  const path = await orig<typeof import("path")>();
  const join = (...parts: string[]) =>
    parts[0]?.startsWith("/var") ? path.posix.join(...parts) : path.join(...parts);
  return { ...path, join, default: { ...path, join } };
});
vi.mock("fs", async (orig) => {
  const fs = await orig<typeof import("fs")>();
  const inVar = (path: unknown) =>
    typeof path === "string" && path.startsWith("/var") ? h.var + path.slice(4) : path;
  const redirected = Object.fromEntries(
    (["existsSync", "readdirSync", "statSync", "unlinkSync"] as const).map((name) => [
      name,
      (path: unknown, ...rest: unknown[]) => (fs[name] as any)(inVar(path), ...rest),
    ]),
  );
  return { ...fs, ...redirected, default: { ...fs, ...redirected } };
});

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;
let encryption: typeof import("../../../src/shared/infrastructure/security/encryption");

beforeAll(async () => {
  h.var = mkdtempSync(join(tmpdir(), "dk-databases-"));
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  ({ appRouter } = await import("../../../src/routers/index"));
  encryption = await import("../../../src/shared/infrastructure/security/encryption");
}, 60_000);

afterAll(async () => {
  rmSync(h.var, { recursive: true, force: true });
  await close?.();
});

const MISSING = "00000000-0000-4000-8000-000000000000";
const BACKUPS = "/var/backups/deploykit";

/** Global role and project role vary independently: only the latter counts here. */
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
/** A running PostgreSQL, with one backup. */
let mainId: string;
/** Imported: it has a password, but no container yet. */
let importedId: string;

const as = (who: Who, apiToken: unknown = null) =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: apiToken as any,
  });
type Caller = ReturnType<typeof as>["database"];
/** The least powerful user who may do almost everything here. */
const operator = () => as("viewerAsOperator").database;

const audit = () => db.select().from(auditLogs).orderBy(auditLogs.createdAt);
const row = async (id = mainId) =>
  (await db.select().from(databases).where(eq(databases.id, id)))[0]!;
const setDatabase = (values: Partial<typeof databases.$inferInsert>, id = mainId) =>
  db.update(databases).set(values).where(eq(databases.id, id));

const inVar = (path: string) => h.var + path.slice(4);
const writeBackup = (path: string, content = "data", date = new Date("2026-01-01")) => {
  const file = inVar(path);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, content);
  utimesSync(file, date, date);
};

/** "ok", or the tRPC error as "CODE: message". */
const outcome = async (call: Promise<unknown>): Promise<string> => {
  try {
    await call;
    return "ok";
  } catch (err: any) {
    return `${err.code}: ${err.message}`;
  }
};

beforeEach(async () => {
  h.docker.length = 0;
  for (const mock of [h.queued, h.schedule, h.unschedule]) {
    mock.mockReset().mockResolvedValue(undefined);
  }
  h.answers = { createAndStart: () => "new-container", getStats: () => ({ cpu: 1 }) };
  rmSync(inVar(BACKUPS), { recursive: true, force: true });
  writeBackup(`${BACKUPS}/main/main_1.sql.gz`);

  await db.execute(
    sql`truncate table users, projects, audit_logs, servers restart identity cascade`,
  );
  const [project] = await db.insert(projects).values({ name: "Shop" }).returning();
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
  const common = {
    projectId,
    type: "postgresql",
    internalPort: 5432,
    dbUser: "admin",
    dbPassword: encryption.encrypt("s3cret"),
  };
  const [main] = await db
    .insert(databases)
    .values({
      ...common,
      name: "main",
      databaseName: "main",
      containerId: "main-container",
      status: "running",
    })
    .returning();
  mainId = main!.id;
  const [imported] = await db
    .insert(databases)
    .values({ ...common, name: "imported", databaseName: "shop" })
    .returning();
  importedId = imported!.id;
});

const UNAUTHENTICATED = "UNAUTHORIZED: Not authenticated";
const NOT_FOUND = "NOT_FOUND: Database not found";
const NEEDS_OPERATOR = "FORBIDDEN: Operator access required for this project";
const NEEDS_ADMIN = "FORBIDDEN: Admin access required for this project";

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
const members = access({ outsider: NOT_FOUND });
const operators = access({ outsider: NEEDS_OPERATOR, viewer: NEEDS_OPERATOR });

const ACCESS: Record<
  string,
  { call: (c: Caller) => Promise<unknown>; expected: Record<Who, string> }
> = {
  byId: { call: (c) => c.byId({ id: mainId }), expected: members },
  create: {
    call: (c) => c.create({ projectId, name: "new", type: "redis" }),
    expected: operators,
  },
  delete: {
    call: (c) => c.delete({ id: mainId }),
    expected: access({ outsider: NEEDS_ADMIN, viewer: NEEDS_ADMIN, operator: NEEDS_ADMIN }),
  },
  start: {
    call: (c) => c.start({ id: importedId }),
    expected: access({ outsider: NOT_FOUND, viewer: NEEDS_OPERATOR }),
  },
  stop: { call: (c) => c.stop({ id: mainId }), expected: operators },
  stats: { call: (c) => c.stats({ id: mainId }), expected: members },
  updateBackupConfig: {
    call: (c) => c.updateBackupConfig({ id: mainId, backupEnabled: false }),
    expected: operators,
  },
  triggerBackup: { call: (c) => c.triggerBackup({ id: mainId }), expected: operators },
  listBackups: { call: (c) => c.listBackups({ id: mainId }), expected: members },
  deleteBackup: {
    call: (c) => c.deleteBackup({ id: mainId, filename: "main_1.sql.gz" }),
    expected: operators,
  },
  restoreBackup: {
    call: (c) => c.restoreBackup({ id: mainId, filename: "main_1.sql.gz" }),
    expected: operators,
  },
};

describe("who may call what", () => {
  for (const [name, { call, expected }] of Object.entries(ACCESS)) {
    it.each(Object.entries(expected) as [Who, string][])(`${name} as %s`, async (who, result) => {
      const before = await db.select().from(databases).orderBy(databases.id);
      expect(await outcome(call(as(who).database))).toBe(result);
      if (result === "ok") return;
      // A refusal must leave no trace.
      expect(await audit()).toEqual([]);
      expect(h.docker).toEqual([]);
      expect(h.queued).not.toHaveBeenCalled();
      expect(h.unschedule).not.toHaveBeenCalled();
      expect(await db.select().from(databases).orderBy(databases.id)).toEqual(before);
      expect(existsSync(inVar(`${BACKUPS}/main/main_1.sql.gz`))).toBe(true);
    });
  }

  it("covers every procedure of the router", () => {
    const names = Object.keys((appRouter as any)._def.procedures)
      .filter((n) => n.startsWith("database."))
      .map((n) => n.slice("database.".length));
    expect(Object.keys(ACCESS).sort()).toEqual(names.sort());
  });

  it("lets a read token query but not mutate", async () => {
    const c = as("globalAdmin", { id: MISSING, name: "agent", scope: "read" }).database;
    expect(await outcome(c.byId({ id: mainId }))).toBe("ok");
    expect(await outcome(c.stop({ id: mainId }))).toBe("FORBIDDEN: This API token is read-only");
  });

  it("refuses a database that does not exist", async () => {
    const c = as("globalAdmin").database;
    const file = { id: MISSING, filename: "x" };
    expect(await outcome(c.byId({ id: MISSING }))).toBe(NOT_FOUND);
    expect(await outcome(c.delete({ id: MISSING }))).toBe(NOT_FOUND);
    expect(await outcome(c.start({ id: MISSING }))).toBe(NOT_FOUND);
    expect(await outcome(c.stats({ id: MISSING }))).toBe(NOT_FOUND);
    expect(await outcome(c.triggerBackup({ id: MISSING }))).toBe(NOT_FOUND);
    expect(await outcome(c.listBackups({ id: MISSING }))).toBe(NOT_FOUND);
    expect(await outcome(c.deleteBackup(file))).toBe(NOT_FOUND);
    expect(await outcome(c.restoreBackup(file))).toBe(NOT_FOUND);
    expect(await outcome(c.stop({ id: MISSING }))).toBe("BAD_REQUEST: No running container");
    expect(await outcome(c.updateBackupConfig({ id: MISSING, backupEnabled: true }))).toMatch(
      /^INTERNAL_SERVER_ERROR/,
    );
    expect(await audit()).toEqual([]);
  });
});

describe("byId", () => {
  it("shows an operator how to connect", async () => {
    const shown = await operator().byId({ id: mainId });
    const stored = await row();
    expect(shown).toEqual({
      ...stored,
      dbPassword: "••••••••",
      connectionString: "postgresql://admin:s3cret@dk-main:5432/main",
      canViewSecrets: true,
      projectRole: "operator",
    });
  });

  it("does not show a viewer", async () => {
    const shown = await as("operatorAsViewer").database.byId({ id: mainId });
    expect(shown).toMatchObject({
      connectionString: "",
      dbPassword: "••••••••",
      canViewSecrets: false,
      projectRole: "viewer",
    });
    expect(JSON.stringify(shown)).not.toContain("s3cret");
  });

  it.each([
    ["mongodb", false, "mongodb://admin:s3cret@dk-main:1/shop?authSource=admin"],
    ["mongodb", true, "mongodb://admin:s3cret@dk-main:1/shop?authSource=admin&replicaSet=rs0"],
    ["mysql", false, "mysql://admin:s3cret@dk-main:1/shop"],
    ["mariadb", false, "mysql://admin:s3cret@dk-main:1/shop"],
    ["redis", false, "redis://dk-main:1"],
  ])("knows the address of a %s (replica set: %s)", async (type, replicaSet, connectionString) => {
    await setDatabase({ type, replicaSet, internalPort: 1, databaseName: "shop" });
    expect(await operator().byId({ id: mainId })).toMatchObject({ connectionString });
  });

  it("leaves out what is not set", async () => {
    await setDatabase({ dbUser: null, dbPassword: null, databaseName: null });
    expect(await operator().byId({ id: mainId })).toMatchObject({
      connectionString: "postgresql://:@dk-main:5432/",
    });
  });
});

const PASSWORD = "[A-Za-z0-9_-]{24}";

describe("create", () => {
  it.each([
    {
      type: "postgresql",
      image: "postgres:16-alpine",
      port: 5432,
      data: "/var/lib/postgresql/data",
      url: `^postgresql://admin:(${PASSWORD})@dk-new:5432/new$`,
      env: (p: string) => ["POSTGRES_USER=admin", `POSTGRES_PASSWORD=${p}`, "POSTGRES_DB=new"],
    },
    {
      type: "mongodb",
      image: "mongo:7",
      port: 27017,
      data: "/data/db",
      url: `^mongodb://admin:(${PASSWORD})@dk-new:27017/new\\?authSource=admin$`,
      env: (p: string) => [
        "MONGO_INITDB_ROOT_USERNAME=admin",
        `MONGO_INITDB_ROOT_PASSWORD=${p}`,
        "MONGO_INITDB_DATABASE=new",
      ],
    },
    {
      type: "mysql",
      image: "mysql:8",
      port: 3306,
      data: "/var/lib/mysql",
      url: `^mysql://admin:(${PASSWORD})@dk-new:3306/new$`,
      env: (p: string) => [
        `MYSQL_ROOT_PASSWORD=${p}`,
        "MYSQL_USER=admin",
        `MYSQL_PASSWORD=${p}`,
        "MYSQL_DATABASE=new",
      ],
    },
    {
      type: "mariadb",
      image: "mariadb:11",
      port: 3306,
      data: "/var/lib/mysql",
      url: `^mysql://admin:(${PASSWORD})@dk-new:3306/new$`,
      env: (p: string) => [
        `MARIADB_ROOT_PASSWORD=${p}`,
        "MARIADB_USER=admin",
        `MARIADB_PASSWORD=${p}`,
        "MARIADB_DATABASE=new",
      ],
    },
  ] as const)("provisions a $type", async ({ type, image, port, data, url, env }) => {
    const created = await operator().create({ projectId, name: "new", type });
    const password = created.connectionString.match(url)?.[1];
    expect(created.generatedPassword).toBe(password);

    expect(h.docker).toEqual([
      ["local", "pullImage", image],
      [
        "local",
        "createAndStart",
        {
          name: "dk-new",
          image,
          env: env(password!),
          networkName: "deploykit-network",
          volumes: [`dk-new-data:${data}`],
          labels: {
            "deploykit.managed": "true",
            "deploykit.type": "database",
            "deploykit.project": projectId,
            "deploykit.service": created.id,
          },
        },
      ],
    ]);
    const stored = await row(created.id);
    expect(stored).toMatchObject({
      projectId,
      name: "new",
      type,
      version: image.split(":")[1],
      internalPort: port,
      dbUser: "admin",
      databaseName: "new",
      containerId: "new-container",
      status: "running",
      replicaSet: false,
      backupEnabled: false,
      backupCron: null,
      backupRetention: 7,
    });
    expect(encryption.decrypt(stored.dbPassword!)).toBe(password);

    const logged = await audit();
    expect(logged).toMatchObject([
      {
        action: "database.create",
        resourceType: "database",
        resourceId: created.id,
        resourceName: "new",
        metadata: { type, projectId },
      },
    ]);
    expect(JSON.stringify(logged)).not.toContain(password);
  });

  it("provisions a redis, which has no credentials", async () => {
    const created = await operator().create({ projectId, name: "new", type: "redis" });
    expect(created.connectionString).toBe("redis://dk-new:6379");
    expect(h.docker[1]![2]).toMatchObject({ env: [], volumes: ["dk-new-data:/data"] });
    expect(await row(created.id)).toMatchObject({
      dbUser: null,
      dbPassword: null,
      databaseName: null,
      status: "running",
    });
  });

  it("starts a mongodb replica set", async () => {
    const created = await operator().create({
      projectId,
      name: "new",
      type: "mongodb",
      replicaSet: true,
    });
    expect(created.connectionString).toMatch(/\?authSource=admin&replicaSet=rs0$/);
    const { command } = h.docker[1]![2] as { command: string[] };
    expect(command.slice(0, 2)).toEqual(["bash", "-c"]);
    expect(command[2]).toContain("mongod --replSet rs0 --keyFile /data/db/replica.key");
    const [where, method, container, argv] = h.docker[2]!;
    expect([where, method, container]).toEqual(["local", "execInContainer", "new-container"]);
    expect(String(argv)).toContain("rs.initiate()");
    // The container has it already.
    expect(String(argv)).not.toContain(created.generatedPassword);
  });

  it("ignores a replica set for anything else, and keeps the version asked for", async () => {
    const created = await operator().create({
      projectId,
      name: "new",
      type: "mysql",
      version: "8.4",
      replicaSet: true,
    });
    expect(await row(created.id)).toMatchObject({ replicaSet: false, version: "8.4" });
    expect(h.docker[1]![2]).not.toHaveProperty("command");
    expect(h.docker).toHaveLength(2);
  });

  it("creates it on its server, even if the image cannot be pulled", async () => {
    const [server] = await db
      .insert(servers)
      .values({ name: "remote", host: "192.0.2.1" } as any)
      .returning();
    h.answers.pullImage = () => {
      throw new Error("offline");
    };
    const { id } = await operator().create({
      projectId,
      name: "new",
      type: "redis",
      serverId: server!.id,
    });
    expect(h.docker.map(([where, method]) => [where, method])).toEqual([
      ["remote", "pullImage"],
      ["remote", "createAndStart"],
    ]);
    expect((await row(id)).serverId).toBe(server!.id);
  });

  it("keeps the row, to be started later, when the container fails", async () => {
    h.answers.createAndStart = () => {
      throw new Error("no space left");
    };
    expect(await outcome(operator().create({ projectId, name: "new", type: "redis" }))).toBe(
      "INTERNAL_SERVER_ERROR: no space left",
    );
    const [left] = await db.select().from(databases).where(eq(databases.name, "new"));
    expect(left).toMatchObject({ containerId: null, status: "idle" });
    expect(await audit()).toEqual([]);
  });
});

/** Every column but the password, plus whether it is set. */
const publicKeys = async () =>
  [...Object.keys(await row()).filter((k) => k !== "dbPassword"), "hasPassword"].sort();

describe("encrypted passwords", () => {
  it("are not returned by create or updateBackupConfig", async () => {
    const created = await operator().create({ projectId, name: "new", type: "mysql" });
    expect(Object.keys(created).sort()).toEqual(
      [...(await publicKeys()), "connectionString", "generatedPassword"].sort(),
    );
    const updated = await operator().updateBackupConfig({ id: mainId, backupEnabled: false });
    expect(Object.keys(updated).sort()).toEqual(await publicKeys());
  });
});

describe("start", () => {
  it("starts the container it has", async () => {
    await setDatabase({ status: "stopped" });
    expect(await operator().start({ id: mainId })).toEqual({ success: true, provisioned: false });
    expect(h.docker).toEqual([["local", "start", "main-container"]]);
    expect((await row()).status).toBe("running");
    expect(await audit()).toMatchObject([{ action: "database.restart", resourceName: "main" }]);
  });

  it("provisions one that was imported, with the password it came with", async () => {
    expect(await operator().start({ id: importedId })).toEqual({
      success: true,
      provisioned: true,
    });
    expect(h.docker[1]![2]).toMatchObject({
      name: "dk-imported",
      env: ["POSTGRES_USER=admin", "POSTGRES_PASSWORD=s3cret", "POSTGRES_DB=shop"],
    });
    expect(await row(importedId)).toMatchObject({
      containerId: "new-container",
      status: "running",
    });
    expect(await audit()).toMatchObject([
      { action: "database.create", metadata: { provisioned: true, type: "postgresql" } },
    ]);
  });

  it("cannot provision one without a password, unless it needs none", async () => {
    await setDatabase({ dbPassword: null, databaseName: null }, importedId);
    expect(await outcome(operator().start({ id: importedId }))).toBe(
      "BAD_REQUEST: This database has no stored password, so its container cannot be created.",
    );
    expect(h.docker).toEqual([]);
    await setDatabase({ type: "redis" }, importedId);
    expect(await outcome(operator().start({ id: importedId }))).toBe("ok");
  });
});

describe("stop", () => {
  it("stops it", async () => {
    expect(await operator().stop({ id: mainId })).toEqual({ success: true });
    expect(h.docker).toEqual([["local", "stop", "main-container"]]);
    expect((await row()).status).toBe("stopped");
    expect(await audit()).toMatchObject([{ action: "database.stop", resourceName: "main" }]);
  });

  it("keeps the status when Docker fails", async () => {
    h.answers.stop = () => {
      throw new Error("docker is down");
    };
    expect(await outcome(operator().stop({ id: mainId }))).toBe(
      "INTERNAL_SERVER_ERROR: docker is down",
    );
    expect((await row()).status).toBe("running");
    expect(await outcome(operator().stop({ id: importedId }))).toBe(
      "BAD_REQUEST: No running container",
    );
  });
});

describe("stats", () => {
  it("come from Docker, or are empty", async () => {
    expect(await operator().stats({ id: mainId })).toEqual({ cpu: 1 });
    expect(h.docker).toEqual([["local", "getStats", "main-container"]]);
    expect(await operator().stats({ id: importedId })).toBeNull();
    h.answers.getStats = () => {
      throw new Error("docker is down");
    };
    expect(await operator().stats({ id: mainId })).toBeNull();
  });
});

describe("delete", () => {
  it("removes the container, the row and the schedule, but not the backups", async () => {
    expect(await as("viewerAsAdmin").database.delete({ id: mainId })).toEqual({ success: true });
    expect(h.docker).toEqual([["local", "stopAndRemove", "main-container"]]);
    expect(h.unschedule.mock.calls).toEqual([[`backup:${mainId}`]]);
    expect(await row()).toBeUndefined();
    expect(existsSync(inVar(`${BACKUPS}/main/main_1.sql.gz`))).toBe(true);
    expect(await audit()).toMatchObject([
      { action: "database.delete", resourceName: "main", metadata: { type: "postgresql" } },
    ]);
  });

  it("does so even if the container is gone, or never was", async () => {
    h.answers.stopAndRemove = () => {
      throw new Error("no such container");
    };
    expect(await outcome(as("viewerAsAdmin").database.delete({ id: mainId }))).toBe("ok");
    h.docker.length = 0;
    expect(await outcome(as("viewerAsAdmin").database.delete({ id: importedId }))).toBe("ok");
    expect(h.docker).toEqual([]);
    expect(await db.$count(databases)).toBe(0);
  });
});

describe("updateBackupConfig", () => {
  it("saves and schedules it at once", async () => {
    const updated = await operator().updateBackupConfig({
      id: mainId,
      backupEnabled: true,
      backupCron: "0 3 * * *",
      backupRetention: 30,
    });
    const config = { backupEnabled: true, backupCron: "0 3 * * *", backupRetention: 30 };
    expect(updated).toMatchObject({ id: mainId, ...config });
    expect(await row()).toMatchObject(config);
    expect(h.schedule.mock.calls).toEqual([
      [
        `backup:${mainId}`,
        { pattern: "0 3 * * *" },
        { name: "backup", data: { databaseId: mainId } },
      ],
    ]);
    expect(await audit()).toMatchObject([
      { action: "database.update_backup_config", resourceName: "main", metadata: config },
    ]);
  });

  it("keeps what it is not given, and unschedules what is disabled", async () => {
    await setDatabase({ backupEnabled: true, backupCron: "0 3 * * *", backupRetention: 30 });
    await operator().updateBackupConfig({ id: mainId, backupEnabled: false });
    expect(await row()).toMatchObject({
      backupEnabled: false,
      backupCron: "0 3 * * *",
      backupRetention: 30,
    });
    expect(h.schedule).not.toHaveBeenCalled();
    expect(h.unschedule).toHaveBeenCalledWith(`backup:${mainId}`);
  });

  it("refuses a schedule that would never run", async () => {
    expect(
      await outcome(
        operator().updateBackupConfig({ id: mainId, backupEnabled: true, backupCron: "nope" }),
      ),
    ).not.toBe("ok");
    expect(h.schedule).not.toHaveBeenCalled();
    expect(await audit()).toEqual([]);
  });
});

describe("backups", () => {
  it("queues one", async () => {
    expect(await operator().triggerBackup({ id: mainId })).toEqual({ success: true });
    expect(h.queued.mock.calls).toEqual([["backup", { databaseId: mainId }]]);
    expect(await audit()).toMatchObject([
      { action: "database.backup", resourceName: "main", metadata: { manual: true } },
    ]);
  });

  it("lists them newest first", async () => {
    writeBackup(`${BACKUPS}/main/main_2.sql.gz`, "longer", new Date("2026-02-01"));
    writeBackup(`${BACKUPS}/other/other_1.sql.gz`);
    expect(await operator().listBackups({ id: mainId })).toEqual([
      { filename: "main_2.sql.gz", size: 6, createdAt: "2026-02-01T00:00:00.000Z" },
      { filename: "main_1.sql.gz", size: 4, createdAt: "2026-01-01T00:00:00.000Z" },
    ]);
    expect(await operator().listBackups({ id: importedId })).toEqual([]);
  });

  it("deletes one, and only of this database", async () => {
    writeBackup(`${BACKUPS}/other/main_1.sql.gz`);
    const remove = (filename: string) => operator().deleteBackup({ id: mainId, filename });
    expect(await remove("../other/main_1.sql.gz")).toEqual({ success: true });
    expect(existsSync(inVar(`${BACKUPS}/other/main_1.sql.gz`))).toBe(true);
    expect(existsSync(inVar(`${BACKUPS}/main/main_1.sql.gz`))).toBe(false);
    expect(await remove("main_1.sql.gz")).toEqual({ success: true });
  });

  it("does not leave the backups directory, whatever the database is called", async () => {
    writeBackup("/var/secrets/key");
    writeBackup(`${BACKUPS}/loose`);
    // Where game servers keep theirs.
    writeBackup(`${BACKUPS}/@games/key`);
    for (const name of ["../../secrets", "main/../../../secrets", "@games", "..", "."]) {
      await setDatabase({ name });
      expect(await operator().listBackups({ id: mainId })).toEqual([]);
      for (const filename of ["key", "loose"]) {
        await outcome(operator().deleteBackup({ id: mainId, filename }));
        expect(await outcome(operator().restoreBackup({ id: mainId, filename }))).toBe(
          "NOT_FOUND: Backup file not found",
        );
      }
    }
    expect(existsSync(inVar("/var/secrets/key"))).toBe(true);
    expect(existsSync(inVar(`${BACKUPS}/loose`))).toBe(true);
    expect(existsSync(inVar(`${BACKUPS}/@games/key`))).toBe(true);
    expect(h.docker).toEqual([]);
  });
});

describe("restoreBackup", () => {
  const file = `${BACKUPS}/main/main_1.sql.gz`;
  const restore = (filename = "main_1.sql.gz") =>
    operator().restoreBackup({ id: mainId, filename });

  it.each([
    ["postgresql", "psql"],
    ["mongodb", "mongorestore"],
    ["mysql", "command -v mysql"],
    ["mariadb", "command -v mariadb"],
  ])("loads it into a %s, in its own container", async (type, tool) => {
    await setDatabase({ type });
    expect(await restore("ignored/main_1.sql.gz")).toEqual({ success: true });
    expect(h.docker).toHaveLength(1);
    const [where, method, container, argv, options] = h.docker[0]!;
    expect([where, method, container]).toEqual(["local", "execInContainer", "main-container"]);
    expect(String(argv)).toContain(tool);
    expect(options).toMatchObject({ inputFile: file });
    expect(await audit()).toMatchObject([
      {
        action: "database.restore",
        resourceName: "main",
        metadata: { filename: "ignored/main_1.sql.gz", type },
      },
    ]);
  });

  it("restarts a redis, which only then reads it", async () => {
    await setDatabase({ type: "redis" });
    let starts = 0;
    h.answers.getStartedAt = () => `start ${starts++}`;
    expect(await restore()).toEqual({ success: true });
    expect(h.docker.map(([, method]) => method)).toEqual([
      "execInContainer",
      "getStartedAt",
      "execInContainer",
      "getStartedAt",
      "execInContainer",
    ]);
    expect(String(h.docker[2]![3])).toContain("SHUTDOWN NOSAVE");
  });

  it("does so on the database's server", async () => {
    const [server] = await db
      .insert(servers)
      .values({ name: "remote", host: "192.0.2.1" } as any)
      .returning();
    await setDatabase({ serverId: server!.id });
    await restore();
    expect(h.docker.map(([where]) => where)).toEqual(["remote"]);
  });

  it("fails without a file, without a container, or when the command does", async () => {
    expect(await outcome(restore("other.gz"))).toBe("NOT_FOUND: Backup file not found");
    await setDatabase({ containerId: null });
    expect(await outcome(restore())).toBe("BAD_REQUEST: No running container");
    expect(h.docker).toEqual([]);
    await setDatabase({ containerId: "main-container" });
    h.answers.execInContainer = () => {
      throw new Error("exit 1");
    };
    expect(await outcome(restore())).toBe("INTERNAL_SERVER_ERROR: exit 1");
    expect(await audit()).toEqual([]);
  });

  it("passes names as arguments, never as code", async () => {
    await setDatabase({ databaseName: "x; rm -rf /" });
    await restore();
    const argv = h.docker[0]![3] as string[];
    expect(argv.filter((arg) => arg.includes("rm -rf"))).toEqual(["x; rm -rf /"]);
  });
});
