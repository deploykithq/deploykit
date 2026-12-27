import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applications,
  auditLogs,
  composeServices,
  databases,
  domains,
  gameServerPorts,
  gameServers,
  projectMembers,
  projects,
  servers,
  users,
} from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `project.*` and `projectMember.*` promise their clients, checked
 * through the real appRouter on a real database. Written against the routers
 * as they were before the module existed, so it knows nothing of its layers.
 */

const h = vi.hoisted(() => ({
  db: undefined as any,
  /** Every removal outside the database, as "server: what". */
  removed: [] as string[],
  remove: vi.fn(),
  removeGameServer: vi.fn(),
  removeGameBackupSchedule: vi.fn(),
}));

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
function on(serverId: string | null | undefined) {
  return async (what: string) => {
    h.removed.push(`${serverId ? "remote" : "local"}: ${what}`);
    await h.remove(what);
  };
}
vi.mock("../../../src/shared/infrastructure/docker/docker-for-server", () => ({
  getDockerForServer: async (serverId?: string | null) => ({
    isRemote: !!serverId,
    docker: {
      stopAndRemove: (id: string) => on(serverId)(`container ${id}`),
      removeServiceContainers: (id: string) => on(serverId)(`replicas of ${id}`),
    },
  }),
}));
vi.mock("../../../src/shared/infrastructure/compose/compose-for-server", () => ({
  getComposeRunnerForServer: async (serverId?: string | null) => ({
    isRemote: !!serverId,
    runner: {
      down: ({ stackId, stackName, removeVolumes }: any) =>
        on(serverId)(`stack ${stackId} ${stackName}${removeVolumes ? " and volumes" : ""}`),
      removeStack: (id: string) => on(serverId)(`directory of ${id}`),
    },
  }),
}));
vi.mock(
  "../../../src/modules/game-servers/infrastructure/containers/game-server",
  async (orig) => ({
    ...(await orig<
      typeof import("../../../src/modules/game-servers/infrastructure/containers/game-server")
    >()),
    removeGameServer: h.removeGameServer,
  }),
);
vi.mock(
  "../../../src/modules/game-servers/infrastructure/runtime/game-backup-queue",
  async (orig) => ({
    ...(await orig<
      typeof import("../../../src/modules/game-servers/infrastructure/runtime/game-backup-queue")
    >()),
    unscheduleGameBackups: h.removeGameBackupSchedule,
  }),
);

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;
let permissions: typeof import("../../../src/modules/projects/projects.api") &
  typeof import("../../../src/shared/domain/project-role");

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  ({ appRouter } = await import("../../../src/routers/index"));
  permissions = {
    ...(await import("../../../src/modules/projects/projects.api")),
    ...(await import("../../../src/shared/domain/project-role")),
  };
}, 60_000);

afterAll(() => close?.());

const MISSING = "00000000-0000-4000-8000-000000000000";

/**
 * Global role and project role vary independently, because each layer must
 * hold on its own.
 */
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
let otherProjectId: string;
let appId: string;
let databaseId: string;
let gameId: string;
let stackId: string;

type ApiTokenT = { id: string; name: string; scope: "read" | "write" };

const as = (who: Who, apiToken: ApiTokenT | null = null) =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: apiToken as any,
  });

const audit = () => db.select().from(auditLogs).orderBy(auditLogs.createdAt);
const memberOf = async (who: Person) =>
  (await db.select().from(projectMembers).where(eq(projectMembers.userId, people[who].id)))[0]!;

beforeEach(async () => {
  h.removed.length = 0;
  for (const mock of [h.remove, h.removeGameServer, h.removeGameBackupSchedule]) {
    mock.mockReset().mockResolvedValue(undefined);
  }
  await db.execute(sql`truncate table users, projects, audit_logs restart identity cascade`);

  const [project] = await db
    .insert(projects)
    .values({ name: "Shop", createdAt: new Date("2026-01-01") })
    .returning();
  const [other] = await db
    .insert(projects)
    .values({ name: "Other", statusPageSlug: "taken", createdAt: new Date("2026-02-01") })
    .returning();
  projectId = project!.id;
  otherProjectId = other!.id;

  let minute = 0;
  for (const [name, [globalRole, projectRole]] of Object.entries(PEOPLE)) {
    const [user] = await db
      .insert(users)
      .values({ email: `${name}@example.com`, password: "hash", role: globalRole })
      .returning();
    people[name as Person] = user!;
    if (projectRole) {
      await db.insert(projectMembers).values({
        projectId,
        userId: user!.id,
        role: projectRole,
        createdAt: new Date(2026, 0, 1, 0, minute++),
      });
    }
  }

  const [app] = await db
    .insert(applications)
    .values({
      projectId,
      name: "api",
      containerId: "app-container",
      sourceToken: "CIPHER-token",
      webhookSecret: "CIPHER-hook",
      envVars: "CIPHER-env",
    })
    .returning();
  await db.insert(applications).values({ projectId, name: "never-deployed" });
  appId = app!.id;
  await db.insert(domains).values({ applicationId: appId, domain: "shop.example.com", port: 3000 });

  const [database] = await db
    .insert(databases)
    .values({
      projectId,
      name: "main",
      type: "postgresql",
      internalPort: 5432,
      containerId: "db-container",
      dbPassword: "CIPHER-db",
    })
    .returning();
  databaseId = database!.id;

  const [game] = await db
    .insert(gameServers)
    .values({
      projectId,
      name: "world",
      gameId: "terraria",
      gameName: "Terraria",
      specVersion: "1",
      spec: { marker: "SPEC" } as any,
      image: "img",
      memoryMb: 1024,
      secretConfig: "CIPHER-game",
      appliedModEnv: { A: "ENV" },
    })
    .returning();
  gameId = game!.id;
  await db.insert(gameServerPorts).values({
    gameServerId: gameId,
    name: "game",
    protocol: "udp",
    containerPort: 7777,
    hostPort: 7777,
  });

  const [stack] = await db
    .insert(composeServices)
    .values({ projectId, name: "stack", composeFile: "services: {}" } as any)
    .returning();
  stackId = stack!.id;
});

/** "ok", or the tRPC error as "CODE: message". */
const outcome = async (call: Promise<unknown>): Promise<string> => {
  try {
    await call;
    return "ok";
  } catch (err: any) {
    return `${err.code}: ${err.message}`;
  }
};

type Caller = ReturnType<typeof as>;
const UNAUTHENTICATED = "UNAUTHORIZED: Not authenticated";
const NEEDS_GLOBAL_OPERATOR = "FORBIDDEN: Operator access required";
const NEEDS_GLOBAL_ADMIN = "FORBIDDEN: Admin access required";
const NEEDS_PROJECT_OPERATOR = "FORBIDDEN: Operator access required for this project";
const NEEDS_MEMBER_ADMIN = "FORBIDDEN: Admin access required to manage project members";

const everyone = (result: string): Record<Who, string> => ({
  anonymous: UNAUTHENTICATED,
  ...(Object.fromEntries(Object.keys(PEOPLE).map((p) => [p, result])) as Record<Person, string>),
});

const projectOperators = {
  ...everyone(NEEDS_GLOBAL_OPERATOR),
  outsiderOperator: NEEDS_PROJECT_OPERATOR,
  operatorAsViewer: NEEDS_PROJECT_OPERATOR,
  operatorAsOperator: "ok",
  operatorAsAdmin: "ok",
  globalAdmin: "ok",
};
const projectAdmins = (denied: string) => ({
  ...everyone(denied),
  viewerAsAdmin: "ok",
  operatorAsAdmin: "ok",
  globalAdmin: "ok",
});

const ACCESS: Record<
  string,
  { call: (c: Caller) => Promise<unknown>; expected: Record<Who, string> }
> = {
  "project.list": { call: (c) => c.project.list(), expected: everyone("ok") },
  "project.byId": {
    call: (c) => c.project.byId({ id: projectId }),
    expected: {
      ...everyone("ok"),
      outsiderViewer: "NOT_FOUND: Project not found",
      outsiderOperator: "NOT_FOUND: Project not found",
    },
  },
  "project.create": {
    call: (c) => c.project.create({ name: "New" }),
    expected: {
      ...everyone(NEEDS_GLOBAL_OPERATOR),
      outsiderOperator: "ok",
      operatorAsViewer: "ok",
      operatorAsOperator: "ok",
      operatorAsAdmin: "ok",
      globalAdmin: "ok",
    },
  },
  "project.update": {
    call: (c) => c.project.update({ id: projectId, name: "Renamed" }),
    expected: projectOperators,
  },
  "project.updateStatusPage": {
    call: (c) => c.project.updateStatusPage({ id: projectId, enabled: true, slug: "shop" }),
    expected: projectOperators,
  },
  "project.delete": {
    call: (c) => c.project.delete({ id: projectId }),
    expected: { ...everyone(NEEDS_GLOBAL_ADMIN), globalAdmin: "ok" },
  },
  "projectMember.list": {
    call: (c) => c.projectMember.list({ projectId }),
    expected: {
      ...everyone("ok"),
      outsiderViewer: "FORBIDDEN: You are not a member of this project",
      outsiderOperator: "FORBIDDEN: You are not a member of this project",
    },
  },
  "projectMember.myRole": {
    call: (c) => c.projectMember.myRole({ projectId }),
    expected: everyone("ok"),
  },
  "projectMember.availableUsers": {
    call: (c) => c.projectMember.availableUsers({ projectId }),
    expected: projectAdmins(NEEDS_GLOBAL_ADMIN),
  },
  "projectMember.add": {
    call: (c) =>
      c.projectMember.add({ projectId, userId: people.outsiderViewer.id, role: "viewer" }),
    expected: projectAdmins(NEEDS_MEMBER_ADMIN),
  },
  "projectMember.updateRole": {
    call: async (c) =>
      c.projectMember.updateRole({ id: (await memberOf("viewerAsViewer")).id, role: "operator" }),
    expected: projectAdmins(NEEDS_MEMBER_ADMIN),
  },
  "projectMember.remove": {
    call: async (c) => c.projectMember.remove({ id: (await memberOf("viewerAsViewer")).id }),
    expected: projectAdmins(NEEDS_MEMBER_ADMIN),
  },
};

describe("who may call what", () => {
  for (const [name, { call, expected }] of Object.entries(ACCESS)) {
    it.each(Object.entries(expected) as [Who, string][])(`${name} as %s`, async (who, result) => {
      expect(await outcome(call(as(who)))).toBe(result);
      if (result === "ok") return;
      // A refusal must leave no trace.
      expect(await audit()).toEqual([]);
      expect(h.removed).toEqual([]);
      expect(await db.$count(projects)).toBe(2);
      expect(await db.$count(projectMembers)).toBe(6);
    });
  }

  it("covers every procedure of both routers", () => {
    const names = Object.keys((appRouter as any)._def.procedures).filter((n) =>
      /^(project|projectMember)\./.test(n),
    );
    expect(Object.keys(ACCESS).sort()).toEqual(names.sort());
  });

  it("lets a read token query but not mutate", async () => {
    const c = as("globalAdmin", { id: MISSING, name: "agent", scope: "read" });
    expect(await outcome(c.project.byId({ id: projectId }))).toBe("ok");
    expect(await outcome(c.project.delete({ id: projectId }))).toBe(
      "FORBIDDEN: This API token is read-only",
    );
  });
});

describe("project queries", () => {
  const expectNoSecrets = (value: unknown) =>
    expect(JSON.stringify(value)).not.toMatch(/CIPHER|SPEC|"ENV"/);

  it("lists every project, newest first, to a global admin", async () => {
    const rows = await as("globalAdmin").project.list();
    expect(rows.map((r) => r.name)).toEqual(["Other", "Shop"]);
    expect(rows[1]!.applications).toHaveLength(2);
    expect(rows[1]!.databases).toHaveLength(1);
    expectNoSecrets(rows);
  });

  it("lists only their own projects to a member, and none to an outsider", async () => {
    const rows = await as("viewerAsViewer").project.list();
    expect(rows.map((r) => r.id)).toEqual([projectId]);
    expectNoSecrets(rows);
    expect(await as("outsiderOperator").project.list()).toEqual([]);
  });

  it("returns a project with its services and no secrets", async () => {
    const project = await as("viewerAsViewer").project.byId({ id: projectId });
    const api = project.applications.find((a) => a.id === appId)!;
    expect(api).toMatchObject({ hasSourceToken: true, hasWebhookSecret: true });
    expect(api.domains.map((d) => d.domain)).toEqual(["shop.example.com"]);
    expect(project.databases[0]).toMatchObject({ id: databaseId, hasPassword: true });
    expect(project.gameServers[0]).toMatchObject({ id: gameId, ports: [{ hostPort: 7777 }] });
    for (const hidden of ["secretConfig", "spec", "appliedModEnv"]) {
      expect(project.gameServers[0]).not.toHaveProperty(hidden);
    }
    expectNoSecrets(project);
  });

  it("reports a project that does not exist to a global admin", async () => {
    expect(await outcome(as("globalAdmin").project.byId({ id: MISSING }))).toBe(
      "NOT_FOUND: Project not found",
    );
  });
});

describe("project mutations", () => {
  it("makes a non-admin creator admin of the project", async () => {
    const project = await as("outsiderOperator").project.create({ name: "Mine", description: "d" });
    expect(project).toMatchObject({ name: "Mine", description: "d", statusPageEnabled: false });
    expect(await memberOf("outsiderOperator")).toMatchObject({
      projectId: project.id,
      role: "admin",
    });
    expect(await audit()).toMatchObject([
      {
        action: "project.create",
        resourceType: "project",
        resourceId: project.id,
        resourceName: "Mine",
        userId: people.outsiderOperator.id,
        userEmail: "outsiderOperator@example.com",
        ip: "10.0.0.1",
        metadata: null,
      },
    ]);
  });

  it("adds no membership for a global admin", async () => {
    await as("globalAdmin").project.create({ name: "Mine" });
    expect(await db.$count(projectMembers)).toBe(6);
  });

  it("updates only what it is given", async () => {
    await as("operatorAsOperator").project.update({ id: projectId, description: "first" });
    const updated = await as("operatorAsOperator").project.update({
      id: projectId,
      name: "Renamed",
    });
    expect(updated).toMatchObject({ name: "Renamed", description: "first" });
    expect(updated.updatedAt.getTime()).toBeGreaterThan(updated.createdAt.getTime());
    expect((await audit()).at(-1)).toMatchObject({
      action: "project.update",
      resourceName: "Renamed",
      metadata: { name: "Renamed" },
    });
  });

  it("records the API token an action was taken with", async () => {
    const token = { id: MISSING, name: "agent", scope: "write" } as const;
    await as("operatorAsOperator", token).project.update({ id: projectId, name: "Renamed" });
    expect((await audit())[0]!.metadata).toEqual({
      name: "Renamed",
      apiToken: { id: MISSING, name: "agent" },
    });
  });

  it("still succeeds when the audit log cannot be written", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await db.execute(sql`alter table audit_logs rename to audit_logs_gone`);
    try {
      expect(
        await outcome(as("globalAdmin").project.update({ id: projectId, name: "Renamed" })),
      ).toBe("ok");
      expect(error).toHaveBeenCalled();
    } finally {
      await db.execute(sql`alter table audit_logs_gone rename to audit_logs`);
      error.mockRestore();
    }
  });

  it("fails as an internal error when updating a project that does not exist", async () => {
    const c = as("globalAdmin");
    expect(await outcome(c.project.update({ id: MISSING, name: "x" }))).toMatch(
      /^INTERNAL_SERVER_ERROR/,
    );
    expect(await outcome(c.project.updateStatusPage({ id: MISSING, enabled: false }))).toMatch(
      /^INTERNAL_SERVER_ERROR/,
    );
  });

  it("validates its input", async () => {
    const c = as("globalAdmin");
    expect(await outcome(c.project.create({ name: "" }))).toMatch(/^BAD_REQUEST/);
    expect(await outcome(c.project.update({ id: projectId, name: "" }))).toMatch(/^BAD_REQUEST/);
    expect(await outcome(c.project.byId({ id: "nope" }))).toMatch(/^BAD_REQUEST/);
    expect(
      await outcome(c.project.updateStatusPage({ id: projectId, enabled: true, slug: "Not OK" })),
    ).toMatch(/^BAD_REQUEST/);
  });
});

describe("status page", () => {
  const update = (input: { enabled: boolean; slug?: string; title?: string }) =>
    as("globalAdmin").project.updateStatusPage({ id: projectId, ...input });

  it("needs a slug to be enabled", async () => {
    expect(await outcome(update({ enabled: true }))).toBe(
      "BAD_REQUEST: A slug is required to enable the status page",
    );
  });

  it("refuses a slug another project uses, but accepts its own again", async () => {
    expect(await outcome(update({ enabled: true, slug: "taken" }))).toBe(
      "CONFLICT: That status page slug is already in use",
    );
    await update({ enabled: true, slug: "shop" });
    expect(await outcome(update({ enabled: true, slug: "shop" }))).toBe("ok");
  });

  it("clears the slug and title it is not given", async () => {
    expect(await update({ enabled: true, slug: "shop", title: "Shop" })).toMatchObject({
      statusPageEnabled: true,
      statusPageSlug: "shop",
      statusPageTitle: "Shop",
    });
    expect(await update({ enabled: false })).toMatchObject({
      statusPageEnabled: false,
      statusPageSlug: null,
      statusPageTitle: null,
    });
    expect((await audit())[0]).toMatchObject({
      action: "project.update_status_page",
      metadata: { enabled: true, slug: "shop" },
    });
  });
});

describe("project.delete", () => {
  it("removes containers and schedules first, then the rows", async () => {
    const [undeployed] = await db
      .select()
      .from(applications)
      .where(eq(applications.name, "never-deployed"));
    const rowsLeft: number[] = [];
    const recordRows = async () => {
      rowsLeft.push(await db.$count(projects, eq(projects.id, projectId)));
    };
    h.remove.mockImplementation(recordRows);
    h.removeGameServer.mockImplementation(recordRows);

    expect(await as("globalAdmin").project.delete({ id: projectId })).toEqual({ success: true });

    expect([...h.removed].sort()).toEqual(
      [
        // By label, so every replica goes, not only the one in `containerId`.
        `local: replicas of ${appId}`,
        `local: container dk-maint-${appId}`,
        `local: replicas of ${undeployed!.id}`,
        `local: container dk-maint-${undeployed!.id}`,
        "local: container db-container",
        // Its volumes and directory stay, like a game server's.
        `local: stack ${stackId} stack`,
      ].sort(),
    );
    expect(h.removeGameBackupSchedule.mock.calls).toEqual([[gameId]]);
    expect(h.removeGameServer).toHaveBeenCalledTimes(1);
    const [game, deleteData] = h.removeGameServer.mock.calls[0]!;
    // The whole row: removal reads the spec. `false` keeps volumes and backups.
    expect(game).toMatchObject({ id: gameId, spec: { marker: "SPEC" } });
    expect(deleteData).toBe(false);
    expect(rowsLeft).toEqual(Array(7).fill(1));

    expect((await db.select().from(projects)).map((p) => p.id)).toEqual([otherProjectId]);
    for (const table of [applications, databases, gameServers, composeServices, projectMembers]) {
      expect(await db.$count(table)).toBe(0);
    }
    expect(await audit()).toMatchObject([
      {
        action: "project.delete",
        resourceId: projectId,
        resourceName: "Shop",
        metadata: { appsDeleted: 2, dbsDeleted: 1, gameServersDeleted: 1, stacksDeleted: 1 },
      },
    ]);
  });

  it("removes each service from the server it runs on", async () => {
    const [server] = await db
      .insert(servers)
      .values({ name: "remote", host: "192.0.2.1" } as any)
      .returning();
    for (const table of [applications, databases, composeServices]) {
      await db.update(table).set({ serverId: server!.id });
    }
    await as("globalAdmin").project.delete({ id: projectId });
    expect(h.removed).toHaveLength(6);
    expect(h.removed.filter((r) => !r.startsWith("remote: "))).toEqual([]);
  });

  it("deletes the project even when containers cannot be removed", async () => {
    h.remove.mockRejectedValue(new Error("no such container"));
    h.removeGameServer.mockRejectedValue(new Error("docker is down"));
    expect(await outcome(as("globalAdmin").project.delete({ id: projectId }))).toBe("ok");
    expect(await db.$count(projects)).toBe(1);
  });

  it("keeps the project when a backup schedule cannot be removed", async () => {
    h.removeGameBackupSchedule.mockRejectedValue(new Error("redis is down"));
    expect(await outcome(as("globalAdmin").project.delete({ id: projectId }))).toBe(
      "INTERNAL_SERVER_ERROR: redis is down",
    );
    expect(await db.$count(projects)).toBe(2);
    expect(await audit()).toEqual([]);
  });

  it("succeeds for a project that does not exist", async () => {
    expect(await as("globalAdmin").project.delete({ id: MISSING })).toEqual({ success: true });
    expect(await audit()).toMatchObject([
      { resourceId: MISSING, resourceName: null, metadata: { appsDeleted: 0 } },
    ]);
  });
});

describe("project members", () => {
  it("lists members in joining order, without password hashes", async () => {
    const members = await as("viewerAsViewer").projectMember.list({ projectId });
    expect(members.map((m) => m.email)).toEqual(
      [
        "viewerAsViewer",
        "viewerAsOperator",
        "viewerAsAdmin",
        "operatorAsViewer",
        "operatorAsOperator",
        "operatorAsAdmin",
      ].map((n) => `${n}@example.com`),
    );
    expect(Object.keys(members[0]!).sort()).toEqual([
      "createdAt",
      "email",
      "globalRole",
      "id",
      "projectId",
      "role",
      "userId",
    ]);
    expect(members[1]).toMatchObject({ role: "operator", globalRole: "viewer" });
  });

  it("reports the caller's effective role", async () => {
    const role = async (who: Person) => (await as(who).projectMember.myRole({ projectId })).role;
    expect(await role("globalAdmin")).toBe("admin");
    expect(await role("viewerAsOperator")).toBe("operator");
    expect(await role("operatorAsViewer")).toBe("viewer");
    expect(await role("outsiderOperator")).toBeNull();
  });

  it("offers the users that can still be added", async () => {
    const available = await as("globalAdmin").projectMember.availableUsers({ projectId });
    expect(available).toEqual([
      { id: people.outsiderOperator.id, email: "outsiderOperator@example.com", role: "operator" },
      { id: people.outsiderViewer.id, email: "outsiderViewer@example.com", role: "viewer" },
    ]);
  });

  it("adds a member", async () => {
    const userId = people.outsiderViewer.id;
    const member = await as("viewerAsAdmin").projectMember.add({
      projectId,
      userId,
      role: "operator",
    });
    expect(member).toMatchObject({ projectId, userId, role: "operator" });
    expect(await audit()).toMatchObject([
      {
        action: "project_member.add",
        resourceId: projectId,
        metadata: { userId, email: "outsiderViewer@example.com", role: "operator" },
      },
    ]);
  });

  it("refuses unknown users, global admins, duplicates and unknown roles", async () => {
    const add = (userId: string, role: any = "viewer") =>
      outcome(as("globalAdmin").projectMember.add({ projectId, userId, role }));
    expect(await add(MISSING)).toBe("NOT_FOUND: User not found");
    expect(await add(people.globalAdmin.id)).toBe(
      "BAD_REQUEST: Global admins already have full access to all projects",
    );
    expect(await add(people.viewerAsViewer.id)).toBe(
      "CONFLICT: User is already a member of this project. Use update to change their role.",
    );
    expect(await add(people.outsiderViewer.id, "owner")).toMatch(/^BAD_REQUEST/);
  });

  it("changes a role", async () => {
    const { id } = await memberOf("viewerAsViewer");
    const updated = await as("viewerAsAdmin").projectMember.updateRole({ id, role: "operator" });
    expect(updated).toMatchObject({ id, role: "operator" });
    expect(await audit()).toMatchObject([
      {
        action: "project_member.update",
        resourceId: projectId,
        metadata: { email: "viewerAsViewer@example.com", oldRole: "viewer", newRole: "operator" },
      },
    ]);
  });

  it("removes a member, who loses access at once", async () => {
    const { id } = await memberOf("viewerAsViewer");
    expect(await as("viewerAsAdmin").projectMember.remove({ id })).toEqual({ success: true });
    expect(await outcome(as("viewerAsViewer").project.byId({ id: projectId }))).toBe(
      "NOT_FOUND: Project not found",
    );
    expect(await audit()).toMatchObject([
      {
        action: "project_member.remove",
        metadata: { email: "viewerAsViewer@example.com", role: "viewer" },
      },
    ]);
  });

  it("reports a membership that does not exist", async () => {
    const c = as("globalAdmin");
    expect(await outcome(c.projectMember.remove({ id: MISSING }))).toBe(
      "NOT_FOUND: Member not found",
    );
    expect(await outcome(c.projectMember.updateRole({ id: MISSING, role: "viewer" }))).toBe(
      "NOT_FOUND: Member not found",
    );
  });

  it("does not let an admin of one project manage another's members", async () => {
    const [foreign] = await db
      .insert(projectMembers)
      .values({ projectId: otherProjectId, userId: people.outsiderViewer.id, role: "viewer" })
      .returning();
    const c = as("viewerAsAdmin");
    expect(await outcome(c.projectMember.remove({ id: foreign!.id }))).toBe(NEEDS_MEMBER_ADMIN);
    expect(await outcome(c.projectMember.updateRole({ id: foreign!.id, role: "admin" }))).toBe(
      NEEDS_MEMBER_ADMIN,
    );
  });
});

/** Every other router authorizes through these. */
describe("project permissions", () => {
  const resolvers = () =>
    [
      [permissions.getProjectRole, projectId],
      [permissions.getProjectRoleByAppId, appId],
      [permissions.getProjectRoleByDbId, databaseId],
      [permissions.getProjectRoleByGameServerId, gameId],
      [permissions.getProjectRoleByComposeId, stackId],
    ] as const;

  it("resolves the project role from any resource of the project", async () => {
    for (const [resolve, id] of resolvers()) {
      expect(await resolve(people.viewerAsOperator, id)).toBe("operator");
      expect(await resolve(people.operatorAsViewer, id)).toBe("viewer");
      expect(await resolve(people.globalAdmin, id)).toBe("admin");
      expect(await resolve(people.outsiderOperator, id)).toBeNull();
    }
  });

  it("gives nobody but a global admin a role on a missing resource", async () => {
    for (const [resolve] of resolvers()) {
      expect(await resolve(people.operatorAsAdmin, MISSING)).toBeNull();
      expect(await resolve(people.globalAdmin, MISSING)).toBe("admin");
    }
  });

  it("lists memberships only", async () => {
    expect(await permissions.getAccessibleProjectIds(people.viewerAsViewer)).toEqual([projectId]);
    expect(await permissions.getAccessibleProjectIds(people.globalAdmin)).toEqual([]);
  });

  it("ranks the roles", () => {
    const { canView, canOperate, isAdmin, canViewSecrets } = permissions;
    const table = (["admin", "operator", "viewer", null] as const).map((r) =>
      [canView, canOperate, isAdmin, canViewSecrets].map((check) => check(r)),
    );
    expect(table).toEqual([
      [true, true, true, true],
      [true, true, false, true],
      [true, false, false, false],
      [false, false, false, false],
    ]);
  });
});
