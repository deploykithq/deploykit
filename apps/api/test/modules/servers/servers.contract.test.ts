import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applications,
  auditLogs,
  databases,
  composeServices,
  projectMembers,
  projects,
  servers,
  sshKeys,
  users,
} from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `server.*` and `sshKey.*` promise their clients, checked through the
 * real appRouter on a real database. Written against the routers as they were
 * before the module existed, so it knows nothing of its layers.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  return {
    db: undefined as any,
    /** Every call over SSH or to the image cleaner, as [what, ...arguments]. */
    calls: [] as unknown[][],
    answers: {} as Record<string, unknown>,
    ping: true,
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
  createQueue: () => ({}),
}));
vi.mock("../../../src/shared/infrastructure/docker/docker-daemon", async (orig) => ({
  ...(await orig<typeof import("../../../src/shared/infrastructure/docker/docker-daemon")>()),
  docker: {
    ping: async () => {
      if (!h.ping) throw new Error("no socket");
    },
  },
}));
const answer =
  (what: string) =>
  async (...args: unknown[]) => {
    h.calls.push([what, ...args]);
    return h.answers[what];
  };
vi.mock("../../../src/shared/infrastructure/ssh/ssh-client", () => ({
  sshExec: answer("exec"),
  sshTestConnection: answer("test"),
}));
vi.mock("../../../src/modules/servers/infrastructure/runtime/remote-machine", () => ({
  sshDockerHealthCheck: answer("docker"),
  sshGetServerInfo: answer("info"),
  sshInstallDocker: answer("install"),
}));
vi.mock("../../../src/modules/servers/infrastructure/runtime/image-cleaner", () => ({
  pruneServerImages: answer("prune"),
  pruneAllServers: answer("pruneAll"),
}));

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;
let encryption: typeof import("../../../src/shared/infrastructure/security/encryption");
let keygen: typeof import("../../../src/modules/servers/infrastructure/runtime/ssh-keygen");
let pair: { privateKey: string; publicKey: string; fingerprint: string };

const MISSING = "00000000-0000-4000-8000-000000000000";
const ROLES = ["viewer", "operator", "admin"] as const;
type Role = (typeof ROLES)[number];
const people = {} as Record<Role, UserT>;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  ({ appRouter } = await import("../../../src/routers/index"));
  encryption = await import("../../../src/shared/infrastructure/security/encryption");
  keygen = await import("../../../src/modules/servers/infrastructure/runtime/ssh-keygen");
  pair = keygen.generateKeyPair("ed25519", "me");
  for (const role of ROLES) {
    const [user] = await db
      .insert(users)
      .values({ email: `${role}@example.com`, password: "x", role })
      .returning();
    people[role] = user!;
  }
}, 60_000);
afterAll(() => close?.());

let keyId: string;
let freeKeyId: string;
let remoteId: string;
let localId: string;

const as = (who: Role | "anonymous", apiToken: unknown = null) =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: apiToken as any,
  });
type Caller = ReturnType<typeof as>;
const admin = () => as("admin");

const outcome = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (err) => `${err.code}: ${err.message}`,
  );
/** Its code used to be INTERNAL_SERVER_ERROR, which nobody relies on. */
const message = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (err) => err.message as string,
  );
const audit = () => db.select().from(auditLogs).orderBy(asc(auditLogs.createdAt));
const lastAudit = async () => (await audit()).at(-1);
const serverRow = (id: string) => db.query.servers.findFirst({ where: eq(servers.id, id) });
const keyRow = (id: string) => db.query.sshKeys.findFirst({ where: eq(sshKeys.id, id) });

const HEALTHY = {
  connected: true,
  dockerInstalled: true,
  dockerVersion: "27",
  containers: 2,
  images: 3,
};
const INFO = { os: "Debian", cpuCores: 4, totalMemory: 8e9, totalDisk: 9e10, uptime: "up" };

beforeEach(async () => {
  await db.delete(projects);
  await db.delete(servers);
  await db.delete(sshKeys);
  await db.delete(auditLogs);
  const addKey = async (name: string) => {
    const [key] = await db
      .insert(sshKeys)
      .values({
        name,
        type: "ed25519",
        publicKey: pair.publicKey,
        privateKey: encryption.encrypt("PRIVATE"),
        fingerprint: "SHA256:x",
        createdAt: new Date(name === "used" ? "2026-01-01" : "2026-01-02"),
      })
      .returning();
    return key!.id;
  };
  keyId = await addKey("used");
  freeKeyId = await addKey("free");
  const [remote] = await db
    .insert(servers)
    .values({
      name: "far",
      host: "10.1.1.1",
      port: 2222,
      username: "ops",
      sshKeyId: keyId,
      createdAt: new Date("2026-01-01"),
    })
    .returning();
  remoteId = remote!.id;
  const [local] = await db
    .insert(servers)
    .values({
      name: "here",
      host: "localhost",
      isLocal: true,
      createdAt: new Date("2026-01-02"),
    })
    .returning();
  localId = local!.id;
  h.calls.length = 0;
  h.ping = true;
  h.answers = {
    test: { success: true },
    docker: HEALTHY,
    info: INFO,
    install: { success: true, version: "28" },
    prune: {
      serverId: null,
      serverName: "Local",
      imagesRemoved: 1,
      bytesFreed: 2,
      errors: [],
      dryRun: false,
    },
    pruneAll: [],
  };
});

const SSH = { host: "10.1.1.1", port: 2222, username: "ops", privateKey: "PRIVATE" };

describe("who may do what", () => {
  const calls: Record<string, [Role, (c: Caller) => Promise<unknown>]> = {
    "server.list": ["viewer", (c) => c.server.list()],
    "server.byId": ["viewer", (c) => c.server.byId({ id: remoteId })],
    "server.testConnection": ["operator", (c) => c.server.testConnection({ id: remoteId })],
    "server.healthCheck": ["operator", (c) => c.server.healthCheck({ id: remoteId })],
    "server.create": [
      "admin",
      (c) => c.server.create({ name: "n", host: "h", sshKeyId: freeKeyId }),
    ],
    "server.createLocal": ["admin", (c) => c.server.createLocal()],
    "server.update": ["admin", (c) => c.server.update({ id: remoteId, name: "n" })],
    "server.delete": ["admin", (c) => c.server.delete({ id: remoteId })],
    "server.installDocker": ["admin", (c) => c.server.installDocker({ id: remoteId })],
    "server.pruneImages": ["admin", (c) => c.server.pruneImages({ serverId: null })],
    "server.pruneImagesAll": ["admin", (c) => c.server.pruneImagesAll({})],
    "sshKey.list": ["admin", (c) => c.sshKey.list()],
    "sshKey.byId": ["admin", (c) => c.sshKey.byId({ id: keyId })],
    "sshKey.generate": ["admin", (c) => c.sshKey.generate({ type: "ed25519" })],
    "sshKey.create": ["admin", (c) => c.sshKey.create({ name: "n", privateKey: pair.privateKey })],
    "sshKey.update": ["admin", (c) => c.sshKey.update({ id: keyId, name: "n" })],
    "sshKey.delete": ["admin", (c) => c.sshKey.delete({ id: freeKeyId })],
  };

  describe.each(Object.keys(calls))("%s", (name) => {
    const [least, call] = calls[name]!;

    it("takes a session", async () => {
      expect(await outcome(call(as("anonymous")))).toMatch(/^UNAUTHORIZED/);
    });

    it.each(ROLES)("%s", async (role) => {
      const allowed = ROLES.indexOf(role) >= ROLES.indexOf(least);
      const before = [await db.select().from(servers), await db.select().from(sshKeys)];
      const result = await outcome(call(as(role)));
      if (allowed) return expect(result).toBe("ok");
      expect(result).toMatch(/^FORBIDDEN/);
      expect(h.calls).toEqual([]);
      expect(await audit()).toEqual([]);
      expect([await db.select().from(servers), await db.select().from(sshKeys)]).toEqual(before);
    });

    it("a read token only reads", async () => {
      const reader = as("admin", { id: MISSING, name: "t", scope: "read" });
      const reads = ["server.list", "server.byId", "sshKey.list", "sshKey.byId"].includes(name);
      expect(await outcome(call(reader))).toMatch(reads ? /^ok$/ : /^FORBIDDEN/);
    });
  });
});

it("never gives a private key away once stored", async () => {
  const c = admin();
  const all = [
    await c.server.list(),
    await c.server.byId({ id: remoteId }),
    await c.server.update({ id: remoteId, name: "n" }),
    await c.sshKey.list(),
    await c.sshKey.byId({ id: keyId }),
    await c.sshKey.create({ name: "n", privateKey: pair.privateKey }),
    await c.sshKey.update({ id: keyId, name: "n" }),
    await audit(),
  ];
  expect(JSON.stringify(all)).not.toMatch(/privateKey|PRIVATE/);
});

describe("server queries", () => {
  const key = () => ({ id: keyId, name: "used", type: "ed25519", fingerprint: "SHA256:x" });

  it("list gives them newest first, with what runs on them", async () => {
    const [project] = await db.insert(projects).values({ name: "p" }).returning();
    const projectId = project!.id;
    const [app] = await db
      .insert(applications)
      .values({ projectId, name: "app", serverId: remoteId } as any)
      .returning();
    const [database] = await db
      .insert(databases)
      .values({ projectId, name: "db", type: "redis", internalPort: 1, serverId: remoteId })
      .returning();
    expect(await admin().server.list()).toEqual([
      { ...(await serverRow(localId)), sshKey: null, applications: [], databases: [] },
      {
        ...(await serverRow(remoteId)),
        sshKey: key(),
        applications: [{ id: app!.id, name: "app", status: "idle", projectId }],
        databases: [{ id: database!.id, name: "db", status: "idle", type: "redis", projectId }],
      },
    ]);
  });

  it("list shows others only what runs in their projects", async () => {
    const seen = async () => {
      const list = await as("operator").server.list();
      expect(list).toHaveLength(2);
      return list.flatMap((s) => [...s.applications, ...s.databases]).map((one) => one.name);
    };
    const ids: string[] = [];
    for (const name of ["mine", "foreign"]) {
      const [project] = await db.insert(projects).values({ name }).returning();
      const projectId = project!.id;
      ids.push(projectId);
      await db
        .insert(applications)
        .values({ projectId, name: `${name}-app`, serverId: remoteId } as any);
      await db.insert(databases).values({
        projectId,
        name: `${name}-db`,
        type: "redis",
        internalPort: 1,
        serverId: localId,
      });
    }
    expect(await seen()).toEqual([]);
    await db
      .insert(projectMembers)
      .values({ projectId: ids[0]!, userId: people.operator.id, role: "viewer" });
    expect((await seen()).sort()).toEqual(["mine-app", "mine-db"]);
  });

  it("byId gives one", async () => {
    expect(await as("viewer").server.byId({ id: remoteId })).toEqual({
      ...(await serverRow(remoteId)),
      sshKey: key(),
    });
    expect(await message(as("viewer").server.byId({ id: MISSING }))).toBe("Server not found");
  });
});

describe("server changes", () => {
  it("create stores it and audits", async () => {
    const created = await admin().server.create({ name: "n", host: "h", sshKeyId: freeKeyId });
    expect(created).toEqual(await serverRow(created.id));
    expect(created).toEqual({
      id: expect.any(String),
      name: "n",
      host: "h",
      port: 22,
      username: "root",
      sshKeyId: freeKeyId,
      isLocal: false,
      status: "disconnected",
      lastHealthCheck: null,
      dockerVersion: null,
      totalCpu: null,
      totalMemory: null,
      totalDisk: null,
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
    expect(await lastAudit()).toMatchObject({
      action: "server.create",
      resourceType: "server",
      resourceId: created.id,
      resourceName: "n",
      metadata: { host: "h", username: "root" },
    });
  });

  it("create refuses a key that does not exist", async () => {
    const call = admin().server.create({ name: "n", host: "h", sshKeyId: MISSING });
    expect(await outcome(call)).not.toBe("ok");
    expect(await db.select().from(servers)).toHaveLength(2);
  });

  it("createLocal makes at most one", async () => {
    expect(await admin().server.createLocal()).toEqual(await serverRow(localId));
    expect(await audit()).toEqual([]);
    await db.delete(servers);
    const created = await admin().server.createLocal();
    expect(created).toEqual(await serverRow(created.id));
    expect(created).toMatchObject({
      name: "Local Server",
      host: "localhost",
      port: 22,
      username: "root",
      sshKeyId: null,
      isLocal: true,
      status: "connected",
    });
    expect(await lastAudit()).toMatchObject({
      action: "server.create",
      resourceId: created.id,
      resourceName: "Local Server",
      metadata: { isLocal: true },
    });
  });

  it("update changes only what it is given", async () => {
    const before = (await serverRow(remoteId))!;
    const updated = await admin().server.update({ id: remoteId, port: 23, sshKeyId: freeKeyId });
    expect(updated).toEqual(await serverRow(remoteId));
    expect(updated).toEqual({
      ...before,
      port: 23,
      sshKeyId: freeKeyId,
      updatedAt: expect.any(Date),
    });
    expect(await lastAudit()).toMatchObject({
      action: "server.update",
      resourceId: remoteId,
      resourceName: "far",
      metadata: { port: 23, sshKeyId: freeKeyId },
    });
    expect(await outcome(admin().server.update({ id: MISSING, port: 1 }))).not.toBe("ok");
  });

  it("delete refuses while something is deployed there", async () => {
    const [project] = await db.insert(projects).values({ name: "p" }).returning();
    const projectId = project!.id;
    const remove = () => outcome(admin().server.delete({ id: remoteId }));
    await db.insert(applications).values({ projectId, name: "app", serverId: remoteId } as any);
    expect(await remove()).toBe(
      'CONFLICT: 1 service is still deployed to "far". Delete or move them first.',
    );
    await db
      .insert(databases)
      .values({ projectId, name: "db", type: "redis", internalPort: 1, serverId: remoteId });
    await db
      .insert(composeServices)
      .values({ projectId, name: "stack", composeFile: "services: {}", serverId: remoteId });
    expect(await remove()).toMatch(/^CONFLICT: 3 services are still deployed/);
    expect(await serverRow(remoteId)).toBeDefined();
    expect(await audit()).toEqual([]);
    await db.delete(projects);
    expect(await remove()).toBe("ok");
  });

  it("delete of the local server leaves what runs on it local", async () => {
    const [project] = await db.insert(projects).values({ name: "p" }).returning();
    await db
      .insert(applications)
      .values({ projectId: project!.id, name: "app", serverId: localId } as any);
    expect(await admin().server.delete({ id: localId })).toEqual({ success: true });
    expect(await db.query.applications.findFirst()).toMatchObject({ serverId: null });
  });

  it("delete audits, and does not mind if it is gone", async () => {
    expect(await admin().server.delete({ id: remoteId })).toEqual({ success: true });
    expect(await serverRow(remoteId)).toBeUndefined();
    expect(await lastAudit()).toMatchObject({
      action: "server.delete",
      resourceType: "server",
      resourceId: remoteId,
      resourceName: "far",
    });
    expect(await admin().server.delete({ id: MISSING })).toEqual({ success: true });
  });
});

describe("reaching a server", () => {
  const blank = {
    dockerInstalled: false,
    dockerVersion: undefined,
    containers: undefined,
    images: undefined,
    cpuCores: undefined,
    totalMemory: undefined,
    totalDisk: undefined,
    os: undefined,
    error: undefined,
  };
  const check = (id: string) => as("operator").server.healthCheck({ id });

  it("tests the connection with the server's key", async () => {
    expect(await as("operator").server.testConnection({ id: remoteId })).toEqual({ success: true });
    expect(h.calls).toEqual([["test", SSH]]);
    h.answers.test = { success: false, error: "refused" };
    expect(await as("operator").server.testConnection({ id: remoteId })).toEqual({
      success: false,
      error: "refused",
    });
    expect(await as("operator").server.testConnection({ id: localId })).toEqual({
      success: true,
      message: "Local server",
    });
    expect(h.calls).toHaveLength(2);
  });

  it("says what is missing", async () => {
    await db.update(servers).set({ sshKeyId: null });
    const operator = as("operator").server;
    const noKey = 'Server "far" has no SSH key configured. Attach one from the SSH Keys page.';
    expect(await message(operator.testConnection({ id: remoteId }))).toBe(noKey);
    expect(await message(operator.healthCheck({ id: remoteId }))).toBe(noKey);
    expect(await message(admin().server.installDocker({ id: remoteId }))).toBe(noKey);
    for (const call of [
      operator.testConnection({ id: MISSING }),
      operator.healthCheck({ id: MISSING }),
      admin().server.installDocker({ id: MISSING }),
    ]) {
      expect(await message(call)).toBe("Server not found");
    }
  });

  it("records a healthy server's resources", async () => {
    const { connected: _, ...docker } = HEALTHY;
    const { uptime: __, ...info } = INFO;
    expect(await check(remoteId)).toEqual({ ...blank, ...docker, ...info, status: "connected" });
    expect(h.calls).toEqual([
      ["docker", SSH],
      ["info", SSH],
    ]);
    expect(await serverRow(remoteId)).toMatchObject({
      status: "connected",
      dockerVersion: "27",
      totalCpu: 4,
      totalMemory: 8e9,
      totalDisk: 9e10,
      lastHealthCheck: expect.any(Date),
    });
    expect(await audit()).toEqual([]);
  });

  it("is disconnected without a working Docker, and forgets the old version", async () => {
    await check(remoteId);
    h.answers.docker = { connected: true, dockerInstalled: true, error: "not working" };
    h.answers.info = {};
    expect(await check(remoteId)).toEqual({
      ...blank,
      status: "disconnected",
      dockerInstalled: true,
      error: "not working",
    });
    expect(await serverRow(remoteId)).toMatchObject({
      status: "disconnected",
      dockerVersion: null,
      totalCpu: null,
      totalMemory: null,
      totalDisk: null,
    });
  });

  it("keeps what it knew of a server out of reach", async () => {
    await check(remoteId);
    h.calls.length = 0;
    h.answers.docker = { connected: false, dockerInstalled: false, error: "timed out" };
    expect(await check(remoteId)).toEqual({ ...blank, status: "error", error: "timed out" });
    expect(h.calls).toEqual([["docker", SSH]]);
    expect(await serverRow(remoteId)).toMatchObject({ status: "error", totalCpu: 4 });
  });

  it("asks the local Docker without SSH", async () => {
    expect(await check(localId)).toEqual({
      ...blank,
      status: "connected",
      dockerInstalled: true,
      dockerVersion: "local",
    });
    const healthy = (await serverRow(localId))!;
    expect(healthy).toMatchObject({
      status: "connected",
      dockerVersion: null,
      lastHealthCheck: expect.any(Date),
    });
    h.ping = false;
    expect(await check(localId)).toEqual({
      ...blank,
      status: "error",
      error: "Docker not reachable",
    });
    expect(await serverRow(localId)).toMatchObject({
      status: "error",
      lastHealthCheck: healthy.lastHealthCheck,
    });
    expect(h.calls).toEqual([]);
  });

  it("installs Docker", async () => {
    expect(await admin().server.installDocker({ id: remoteId })).toEqual({
      success: true,
      version: "28",
    });
    expect(h.calls).toEqual([["install", SSH]]);
    const installed = await serverRow(remoteId);
    expect(installed).toMatchObject({
      status: "connected",
      dockerVersion: "28",
      lastHealthCheck: expect.any(Date),
    });
    h.answers.install = { success: false, error: "no curl" };
    expect(await admin().server.installDocker({ id: remoteId })).toEqual({
      success: false,
      error: "no curl",
    });
    expect(await serverRow(remoteId)).toEqual(installed);
    expect(await message(admin().server.installDocker({ id: localId }))).toBe(
      "Cannot install Docker on local server from here",
    );
  });

  it("prunes images", async () => {
    expect(await admin().server.pruneImages({ serverId: remoteId, dryRun: true })).toEqual(
      h.answers.prune,
    );
    expect(await admin().server.pruneImagesAll({ keep: 5 })).toEqual([]);
    expect(h.calls).toEqual([
      ["prune", { serverId: remoteId, keep: 3, dryRun: true }],
      ["pruneAll", { keep: 5, dryRun: false }],
    ]);
  });
});

describe("SSH keys", () => {
  const publicOf = async (id: string) => {
    const { privateKey: _, ...rest } = (await keyRow(id))!;
    return rest;
  };

  it("are listed newest first, with the servers that use them", async () => {
    const used = { ...(await publicOf(keyId)), servers: [{ id: remoteId, name: "far" }] };
    expect(await admin().sshKey.list()).toEqual([
      { ...(await publicOf(freeKeyId)), servers: [] },
      used,
    ]);
    expect(await admin().sshKey.byId({ id: keyId })).toEqual(used);
    expect(await outcome(admin().sshKey.byId({ id: MISSING }))).toBe(
      "NOT_FOUND: SSH key not found",
    );
  });

  it("are generated without being stored", async () => {
    const generated = await admin().sshKey.generate({ type: "ed25519", comment: " laptop " });
    expect(Object.keys(generated).sort()).toEqual([
      "fingerprint",
      "privateKey",
      "publicKey",
      "type",
    ]);
    expect(generated.publicKey).toMatch(/^ssh-ed25519 \S+ laptop$/);
    expect(keygen.parsePrivateKey(generated.privateKey).fingerprint).toBe(generated.fingerprint);
    expect((await admin().sshKey.generate({ type: "ed25519" })).publicKey).toMatch(
      / admin@example\.com$/,
    );
    expect(await db.select().from(sshKeys)).toHaveLength(2);
    expect(await audit()).toEqual([]);
  });

  it("are stored encrypted, with the public half derived", async () => {
    const created = await admin().sshKey.create({
      name: "n",
      description: "d",
      privateKey: `\n${pair.privateKey}\n`,
    });
    expect(created).toEqual({ ...(await publicOf(created.id)), servers: [] });
    expect(created).toMatchObject({
      name: "n",
      description: "d",
      type: "ed25519",
      publicKey: pair.publicKey,
      fingerprint: pair.fingerprint,
      createdBy: people.admin.id,
    });
    const stored = (await keyRow(created.id))!.privateKey;
    expect(stored).not.toContain("PRIVATE KEY");
    expect(encryption.decrypt(stored)).toBe(pair.privateKey.trim());
    expect(await lastAudit()).toMatchObject({
      action: "ssh_key.create",
      resourceType: "ssh_key",
      resourceId: created.id,
      resourceName: "n",
      metadata: { type: "ed25519", fingerprint: pair.fingerprint },
    });
    const plain = await admin().sshKey.create({ name: "n", privateKey: pair.privateKey });
    expect(plain.description).toBeNull();
  });

  it("are refused if they cannot be read", async () => {
    expect(await outcome(admin().sshKey.create({ name: "n", privateKey: "nonsense" }))).toMatch(
      /^BAD_REQUEST: Could not read the private key/,
    );
    expect(await db.select().from(sshKeys)).toHaveLength(2);
    expect(await audit()).toEqual([]);
  });

  it("can be renamed", async () => {
    const before = await publicOf(keyId);
    const updated = await admin().sshKey.update({ id: keyId, name: "m" });
    expect(updated).toEqual({ ...before, name: "m", updatedAt: expect.any(Date), servers: [] });
    expect((await keyRow(keyId))!.name).toBe("m");
    expect(await lastAudit()).toMatchObject({
      action: "ssh_key.update",
      resourceId: keyId,
      resourceName: "m",
      metadata: { name: "m" },
    });
    expect(await outcome(admin().sshKey.update({ id: MISSING, name: "m" }))).toBe(
      "NOT_FOUND: SSH key not found",
    );
  });

  it("are deleted only when no server uses them", async () => {
    expect(await outcome(admin().sshKey.delete({ id: keyId }))).toBe(
      "CONFLICT: This key is in use by: far. Detach it from those servers first.",
    );
    expect(await audit()).toEqual([]);
    expect(await admin().sshKey.delete({ id: freeKeyId })).toEqual({ success: true });
    expect(await keyRow(freeKeyId)).toBeUndefined();
    expect(await lastAudit()).toMatchObject({
      action: "ssh_key.delete",
      resourceId: freeKeyId,
      resourceName: "free",
      metadata: { type: "ed25519", fingerprint: "SHA256:x" },
    });
    expect(await outcome(admin().sshKey.delete({ id: MISSING }))).toBe(
      "NOT_FOUND: SSH key not found",
    );
  });
});
