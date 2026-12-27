import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applications,
  auditLogs,
  deployments,
  domains,
  githubApps,
  githubInstallations,
  projectMembers,
  projects,
  servers,
  users,
} from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `application.*` promises its clients, checked through the real
 * appRouter on a real database. Written against the router as it was before
 * the module existed, so it knows nothing of its layers.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  return {
    db: undefined as any,
    /** Every Docker call, as [server, method, ...arguments]. */
    docker: [] as unknown[][],
    /** Answers to Docker calls, by method. */
    answers: {} as Record<string, (...args: any[]) => unknown>,
    queued: vi.fn(),
    lock: { taken: false, held: null as string | null },
    installation: vi.fn(),
    repo: vi.fn(),
    emitted: [] as unknown[][],
  };
});

vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/shared/infrastructure/redis/redis", () => ({
  redis: {
    set: async (key: string, token: string) => {
      if (h.lock.taken || h.lock.held) return null;
      h.lock.held = `${key}=${token}`;
      return "OK";
    },
    eval: async (_script: string, _n: number, key: string, token: string) => {
      if (h.lock.held === `${key}=${token}`) h.lock.held = null;
    },
  },
  isRateLimited: vi.fn(async () => false),
}));
vi.mock("../../../src/shared/infrastructure/queue/job-queue", () => ({
  createQueue: (name: string) => ({ deploy: { add: h.queued } })[name] ?? {},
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
vi.mock("../../../src/modules/github/infrastructure/runtime/github-app", async (orig) => ({
  ...(await orig<typeof import("../../../src/modules/github/infrastructure/runtime/github-app")>()),
  getInstallationById: h.installation,
  installationCanAccessRepo: h.repo,
}));
vi.mock("../../../src/shared/infrastructure/realtime/socket", async (orig) => ({
  ...(await orig<typeof import("../../../src/shared/infrastructure/realtime/socket")>()),
  emitDeployStatus: (...args: unknown[]) => h.emitted.push(["deploy", ...args]),
  emitServiceStatus: (...args: unknown[]) => h.emitted.push(["service", ...args]),
}));

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;
let encryption: typeof import("../../../src/shared/infrastructure/security/encryption");

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  ({ appRouter } = await import("../../../src/routers/index"));
  encryption = await import("../../../src/shared/infrastructure/security/encryption");
}, 60_000);

afterAll(() => close?.());

const MISSING = "00000000-0000-4000-8000-000000000000";
const SHA = "a".repeat(40);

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
/** Deployed, with a domain, a finished deployment and every secret set. */
let appId: string;
let domainId: string;
let deploymentId: string;
/** Never deployed: no container, domain, repository or secret. */
let bareId: string;
let previewId: string;
let installationId: string;

const as = (who: Who, apiToken: unknown = null) =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: apiToken as any,
  });
type Caller = ReturnType<typeof as>;
/** The least powerful user who may do almost everything here. */
const operator = () => as("viewerAsOperator").application;

const audit = () => db.select().from(auditLogs).orderBy(auditLogs.createdAt);
const appRow = async (id = appId) =>
  (await db.select().from(applications).where(eq(applications.id, id)))[0]!;
const setApp = (values: Partial<typeof applications.$inferInsert>, id = appId) =>
  db.update(applications).set(values).where(eq(applications.id, id));
const deploymentsOf = (id: string) =>
  db.select().from(deployments).where(eq(deployments.applicationId, id));
const dockerCalls = () => h.docker.map(([, method]) => method);

/** "ok", or the tRPC error as "CODE: message". */
const outcome = async (call: Promise<unknown>): Promise<string> => {
  try {
    await call;
    return "ok";
  } catch (err: any) {
    return `${err.code}: ${err.message}`;
  }
};
const codeOf = async (call: Promise<unknown>) => (await outcome(call)).split(":")[0];

beforeEach(async () => {
  h.docker.length = 0;
  h.emitted.length = 0;
  h.lock = { taken: false, held: null };
  h.queued.mockReset().mockResolvedValue(undefined);
  h.installation
    .mockReset()
    .mockImplementation(async (id: string) => (id === installationId ? { id } : null));
  h.repo.mockReset().mockResolvedValue({
    id: 42,
    fullName: "acme/shop",
    htmlUrl: "https://github.com/acme/shop",
    defaultBranch: "trunk",
  });
  h.answers = {
    hasImage: () => true,
    getImageVolumes: () => ["/var/data"],
    createAndStart: () => "new-container",
    deployApp: () => "new-container",
    getLogs: () => "some logs",
    getStats: () => ({ cpu: 1 }),
    listServiceContainers: () => [{ id: "c", name: "dk-api", state: "running" }],
  };

  await db.execute(
    sql`truncate table users, projects, audit_logs, servers, github_apps restart identity cascade`,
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

  const [githubApp] = await db
    .insert(githubApps)
    .values({
      appId: 1,
      slug: "s",
      name: "n",
      clientId: "c",
      clientSecret: "x",
      privateKey: "x",
      webhookSecret: "x",
    } as any)
    .returning();
  const [installation] = await db
    .insert(githubInstallations)
    .values({
      githubAppId: githubApp!.id,
      installationId: 7,
      accountLogin: "acme",
      accountType: "Organization",
    } as any)
    .returning();
  installationId = installation!.id;

  const [app] = await db
    .insert(applications)
    .values({
      projectId,
      name: "api",
      repositoryUrl: "https://github.com/acme/api",
      port: 3000,
      containerId: "app-container",
      status: "running",
      volumes: ["dk-api-files:/files"],
      sourceToken: "CIPHER-token",
      webhookSecret: "CIPHER-hook",
      envVars: encryption.encryptEnvVars({ KEY: "value" }),
    })
    .returning();
  appId = app!.id;
  const [bare] = await db.insert(applications).values({ projectId, name: "bare" }).returning();
  bareId = bare!.id;
  const [preview] = await db
    .insert(applications)
    .values({
      projectId,
      name: "api-pr5",
      isPreview: true,
      parentApplicationId: appId,
      previewPrNumber: 5,
      containerId: "preview-container",
      sourceToken: "CIPHER-preview",
      envVars: "CIPHER-env",
    })
    .returning();
  previewId = preview!.id;
  const [domain] = await db
    .insert(domains)
    .values({ applicationId: appId, domain: "shop.example.com", port: 3000 })
    .returning();
  domainId = domain!.id;
  const [deployment] = await db
    .insert(deployments)
    .values({
      applicationId: appId,
      status: "success",
      imageName: "dk-api:old",
      commitHash: SHA,
      createdAt: new Date("2026-01-01"),
    })
    .returning();
  deploymentId = deployment!.id;
});

const UNAUTHENTICATED = "UNAUTHORIZED: Not authenticated";
const NOT_FOUND = "NOT_FOUND: Application not found";
const NEEDS_OPERATOR = "FORBIDDEN: Operator access required for this project";
const NEEDS_ADMIN = "FORBIDDEN: Admin access required for this project";
const BUSY = "CONFLICT: A deployment is already in progress for this application";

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
const admins = access({ outsider: NEEDS_ADMIN, viewer: NEEDS_ADMIN, operator: NEEDS_ADMIN });

const ACCESS: Record<
  string,
  { call: (c: Caller["application"]) => Promise<unknown>; expected: Record<Who, string> }
> = {
  byId: { call: (c) => c.byId({ id: appId }), expected: members },
  create: {
    call: (c) => c.create({ projectId, name: "new", sourceType: "github" }),
    expected: operators,
  },
  update: { call: (c) => c.update({ id: appId, name: "renamed" }), expected: operators },
  delete: { call: (c) => c.delete({ id: appId }), expected: admins },
  updateEnvVars: {
    call: (c) => c.updateEnvVars({ id: appId, envVars: { A: "1" } }),
    expected: operators,
  },
  addDomain: {
    call: (c) => c.addDomain({ serviceId: appId, domain: "b.example.com", port: 80 }),
    expected: operators,
  },
  removeDomain: { call: (c) => c.removeDomain({ domainId }), expected: operators },
  deploy: { call: (c) => c.deploy({ id: appId }), expected: operators },
  deployBranch: { call: (c) => c.deployBranch({ id: appId, branch: "dev" }), expected: operators },
  rollback: {
    call: (c) => c.rollback({ applicationId: appId, deploymentId }),
    expected: operators,
  },
  start: { call: (c) => c.start({ id: appId }), expected: operators },
  stop: { call: (c) => c.stop({ id: appId }), expected: operators },
  setMaintenance: {
    call: (c) => c.setMaintenance({ id: appId, enabled: true }),
    expected: access({ outsider: NOT_FOUND, viewer: NEEDS_OPERATOR }),
  },
  logs: { call: (c) => c.logs({ id: appId }), expected: members },
  stats: { call: (c) => c.stats({ id: appId }), expected: members },
  instances: { call: (c) => c.instances({ id: appId }), expected: members },
  deployments: { call: (c) => c.deployments({ id: appId }), expected: members },
  listPreviews: { call: (c) => c.listPreviews({ parentId: appId }), expected: members },
  deletePreview: { call: (c) => c.deletePreview({ id: previewId }), expected: operators },
};

describe("who may call what", () => {
  for (const [name, { call, expected }] of Object.entries(ACCESS)) {
    it.each(Object.entries(expected) as [Who, string][])(`${name} as %s`, async (who, result) => {
      const before = await db.select().from(applications).orderBy(applications.id);
      expect(await outcome(call(as(who).application))).toBe(result);
      if (result === "ok") return;
      // A refusal must leave no trace.
      expect(await audit()).toEqual([]);
      expect(h.docker).toEqual([]);
      expect(h.queued).not.toHaveBeenCalled();
      expect(await db.select().from(applications).orderBy(applications.id)).toEqual(before);
      expect(await db.$count(deployments)).toBe(1);
      expect(await db.$count(domains)).toBe(1);
    });
  }

  it("covers every procedure of the router", () => {
    const names = Object.keys((appRouter as any)._def.procedures)
      .filter((n) => n.startsWith("application."))
      .map((n) => n.slice("application.".length));
    expect(Object.keys(ACCESS).sort()).toEqual(names.sort());
  });

  it("lets a read token query but not mutate", async () => {
    const c = as("globalAdmin", { id: MISSING, name: "agent", scope: "read" }).application;
    expect(await outcome(c.byId({ id: appId }))).toBe("ok");
    expect(await outcome(c.deploy({ id: appId }))).toBe("FORBIDDEN: This API token is read-only");
  });

  it.each([
    ["byId", NOT_FOUND],
    ["delete", NOT_FOUND],
    ["deploy", NOT_FOUND],
    ["logs", NOT_FOUND],
    ["stats", NOT_FOUND],
    ["instances", NOT_FOUND],
    ["start", "BAD_REQUEST: No container to start"],
    ["stop", "BAD_REQUEST: No container to stop"],
    ["deletePreview", "NOT_FOUND: Preview not found"],
  ])("%s refuses an application that does not exist", async (name, result) => {
    expect(await outcome((as("globalAdmin").application as any)[name]({ id: MISSING }))).toBe(
      result,
    );
  });

  it("fails on an application that does not exist where only an admin gets that far", async () => {
    const c = as("globalAdmin").application;
    expect(await codeOf(c.update({ id: MISSING, name: "x" }))).toBe("INTERNAL_SERVER_ERROR");
    expect(await codeOf(c.updateEnvVars({ id: MISSING, envVars: {} }))).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(
      await codeOf(c.addDomain({ serviceId: MISSING, domain: "x.example.com", port: 1 })),
    ).toBe("INTERNAL_SERVER_ERROR");
    expect(await codeOf(c.create({ projectId: MISSING, name: "x", sourceType: "github" }))).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(await outcome(c.setMaintenance({ id: MISSING, enabled: false }))).toBe(NOT_FOUND);
    expect(await outcome(c.deployBranch({ id: MISSING, branch: "x" }))).toBe(NOT_FOUND);
    expect(await outcome(c.rollback({ applicationId: MISSING, deploymentId }))).toBe(NOT_FOUND);
    expect(await c.deployments({ id: MISSING })).toEqual([]);
    expect(await c.listPreviews({ parentId: MISSING })).toEqual([]);
    expect(await audit()).toEqual([]);
  });
});

/** Every column but the secrets, plus whether they are set. */
const publicKeys = (row: object) =>
  [
    ...Object.keys(row).filter((k) => !["sourceToken", "webhookSecret", "envVars"].includes(k)),
    "hasSourceToken",
    "hasWebhookSecret",
  ].sort();

describe("byId", () => {
  it("shows an operator the environment, and nobody the secrets", async () => {
    const app = await operator().byId({ id: appId });
    expect(app).toMatchObject({
      id: appId,
      envVars: { KEY: "value" },
      canViewEnv: true,
      hasSourceToken: true,
      hasWebhookSecret: true,
      projectRole: "operator",
      domains: [{ id: domainId }],
      deployments: [{ id: deploymentId }],
    });
    expect(Object.keys(app).sort()).toEqual(
      [
        ...publicKeys(await appRow()),
        "envVars",
        "canViewEnv",
        "projectRole",
        "domains",
        "deployments",
      ].sort(),
    );
    expect(JSON.stringify(app)).not.toContain("CIPHER");
  });

  it("hides the environment from a viewer", async () => {
    const app = await as("operatorAsViewer").application.byId({ id: appId });
    expect(app).toMatchObject({ canViewEnv: false, projectRole: "viewer" });
    // Not toMatchObject: an empty object there matches any other.
    expect(app.envVars).toEqual({});
  });

  it("reports what is not set", async () => {
    expect(await operator().byId({ id: bareId })).toMatchObject({
      envVars: {},
      canViewEnv: true,
      hasSourceToken: false,
      hasWebhookSecret: false,
      domains: [],
      deployments: [],
    });
  });
});

describe("create", () => {
  it("stores what it is given, with the token encrypted", async () => {
    const created = await operator().create({
      projectId,
      name: "new",
      sourceType: "github",
      repositoryUrl: "https://github.com/acme/new",
      sourceToken: "ghp_x",
      rootDirectory: "apps/web",
      startCommand: "npm start",
      port: 8080,
      volumes: ["dk-new:/data:ro", "/srv/new:/srv"],
      cpuLimit: 500,
      replicas: 2,
      autoscaleEnabled: true,
    });
    const row = await appRow(created.id);
    expect(row).toMatchObject({
      projectId,
      name: "new",
      branch: "main",
      buildType: "nixpacks",
      dockerfilePath: "./Dockerfile",
      rootDirectory: "apps/web",
      startCommand: "npm start",
      port: 8080,
      volumes: ["dk-new:/data:ro", "/srv/new:/srv"],
      cpuLimit: 500,
      memoryLimit: null,
      replicas: 2,
      autoscaleEnabled: true,
      autoscaleMin: 1,
      autoscaleMax: 3,
      autoscaleCooldown: 180,
      healthCheckType: "http",
      healthCheckPath: "/",
      healthCheckTimeout: 5,
      healthCheckInterval: 10,
      healthCheckRetries: 6,
      healthCheckRequired: false,
      commitStatusEnabled: true,
      status: "idle",
      containerId: null,
      webhookSecret: null,
      isPreview: false,
      previewEnabled: false,
      statusPageVisible: false,
      scanEnabled: null,
      maintenanceEnabled: false,
      githubInstallationId: null,
    });
    expect(encryption.decrypt(row.sourceToken!)).toBe("ghp_x");

    const { sourceToken: _t, webhookSecret: _w, envVars: _e, ...rest } = row;
    expect(created).toEqual({ ...rest, hasSourceToken: true, hasWebhookSecret: false });
    expect(await audit()).toMatchObject([
      {
        action: "application.create",
        resourceType: "application",
        resourceId: created.id,
        resourceName: "new",
        userId: people.viewerAsOperator.id,
        ip: "10.0.0.1",
        metadata: { projectId, sourceType: "github", buildType: "nixpacks" },
      },
    ]);
  });

  it("takes the repository from the GitHub App, never from the client", async () => {
    const create = (branch?: string) =>
      operator().create({
        projectId,
        name: "new",
        sourceType: "github",
        repositoryUrl: "https://github.com/evil/repo",
        sourceToken: "ghp_x",
        branch,
        githubInstallationId: installationId,
        githubRepoId: 42,
      });
    expect(await create()).toMatchObject({
      githubInstallationId: installationId,
      githubRepoId: 42,
      githubRepoFullName: "acme/shop",
      repositoryUrl: "https://github.com/acme/shop",
      branch: "trunk",
      hasSourceToken: false,
    });
    expect(h.repo).toHaveBeenCalledWith({ id: installationId }, 42);
    expect(await create("dev")).toMatchObject({ branch: "dev" });
  });

  it("ignores half a GitHub connection", async () => {
    const created = await operator().create({
      projectId,
      name: "new",
      sourceType: "github",
      githubRepoId: 42,
    });
    expect(created).toMatchObject({ githubRepoId: null, githubInstallationId: null });
    expect(h.installation).not.toHaveBeenCalled();
  });

  it("stores no volumes for an empty list", async () => {
    const { id } = await operator().create({
      projectId,
      name: "new",
      sourceType: "github",
      volumes: [],
      sourceToken: "",
    });
    expect(await appRow(id)).toMatchObject({ volumes: null, sourceToken: null });
  });
});

const GITHUB_REFUSALS: [string, () => void, string][] = [
  [
    "an unknown installation",
    () => h.installation.mockResolvedValue(null),
    "NOT_FOUND: GitHub App installation not found",
  ],
  [
    "a repository the installation cannot see",
    () => h.repo.mockResolvedValue(null),
    "FORBIDDEN: That repository is not available to this GitHub App installation.",
  ],
  [
    "a GitHub that fails",
    () => h.repo.mockRejectedValue(new Error("timeout")),
    "BAD_REQUEST: Could not verify repository access: timeout",
  ],
  [
    "a GitHub that fails without saying why",
    () => h.repo.mockRejectedValue(new Error("")),
    "BAD_REQUEST: Could not verify repository access: GitHub is unreachable",
  ],
];

const VOLUME_REFUSALS: [string, string][] = [
  [
    "data",
    'Invalid volume format: "data". Use /host/path:/container/path or volume-name:/container/path',
  ],
  [
    "a:/b:ro:x",
    'Invalid volume format: "a:/b:ro:x". Use /host/path:/container/path or volume-name:/container/path',
  ],
  ["data:relative", `Container path must be absolute and free of '..': "data:relative"`],
  ["data:/a/../b", `Container path must be absolute and free of '..': "data:/a/../b"`],
  ["/srv/../etc:/x", "Volume paths cannot contain '..'"],
  ["/etc:/x", 'Cannot mount "/etc" — sensitive system path'],
  ["/etc//:/x", 'Cannot mount "/etc" — sensitive system path'],
  ["/root/.ssh:/x", 'Cannot mount "/root" — sensitive system path'],
  ["/var/run/docker.sock:/x", 'Cannot mount "/var/run/docker.sock" — sensitive system path'],
  [
    "../data:/x",
    'Invalid volume source: "../data". Use an absolute host path or a Docker volume name',
  ],
  [":/x", 'Invalid volume source: "". Use an absolute host path or a Docker volume name'],
];

describe("what create and update both refuse", () => {
  it.each(GITHUB_REFUSALS)("%s", async (_, arrange, result) => {
    arrange();
    const github = { githubInstallationId: installationId, githubRepoId: 42 };
    const before = await appRow();
    expect(
      await outcome(operator().create({ projectId, name: "new", sourceType: "github", ...github })),
    ).toBe(result);
    expect(await outcome(operator().update({ id: appId, ...github }))).toBe(result);
    expect(await appRow()).toEqual(before);
    expect(await db.$count(applications)).toBe(3);
    expect(await audit()).toEqual([]);
  });

  it.each(VOLUME_REFUSALS)("the volume %s", async (volume, message) => {
    const volumes = ["ok:/ok", volume];
    const before = await appRow();
    expect(
      await outcome(operator().create({ projectId, name: "new", sourceType: "github", volumes })),
    ).toBe(`BAD_REQUEST: ${message}`);
    expect(await outcome(operator().update({ id: appId, name: "x", volumes }))).toBe(
      `BAD_REQUEST: ${message}`,
    );
    expect(await appRow()).toEqual(before);
    expect(await db.$count(applications)).toBe(3);
  });

  it("but not a path that only looks sensitive", async () => {
    const volumes = ["/etcetera:/x", "/srv/etc:/y"];
    expect(await operator().update({ id: appId, volumes })).toMatchObject({ volumes });
  });
});

describe("update", () => {
  it("changes only what it is given", async () => {
    const before = await appRow();
    const updated = await operator().update({ id: appId, name: "renamed", replicas: 3 });
    const after = await appRow();
    expect(after).toEqual({
      ...before,
      name: "renamed",
      replicas: 3,
      updatedAt: after.updatedAt,
    });
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());

    const { sourceToken: _t, webhookSecret: _w, envVars: _e, ...rest } = after;
    expect(updated).toEqual({ ...rest, hasSourceToken: true, hasWebhookSecret: true });
    expect((await audit())[0]).toMatchObject({
      action: "application.update",
      resourceId: appId,
      resourceName: "renamed",
      metadata: { name: "renamed", replicas: 3, hasNewToken: false },
    });
  });

  it("accepts every setting", async () => {
    const [server] = await db
      .insert(servers)
      .values({ name: "remote", host: "192.0.2.1" } as any)
      .returning();
    const settings = {
      name: "n",
      sourceType: "git" as any,
      repositoryUrl: "https://gitlab.com/a/b",
      branch: "dev",
      buildType: "dockerfile" as const,
      dockerfilePath: "./docker/Dockerfile",
      startCommand: "run",
      port: 81,
      serverId: server!.id,
      commitStatusEnabled: false,
      rootDirectory: "apps/api",
      volumes: ["v:/v"],
      cpuLimit: 100,
      memoryLimit: 64,
      replicas: 2,
      autoscaleEnabled: true,
      autoscaleMin: 2,
      autoscaleMax: 5,
      autoscaleCpuTarget: 50,
      autoscaleMemTarget: 60,
      autoscaleCooldown: 30,
      healthCheckType: "tcp" as const,
      healthCheckPath: "/health",
      healthCheckTimeout: 1,
      healthCheckInterval: 2,
      healthCheckRetries: 3,
      healthCheckRequired: true,
      previewEnabled: true,
      previewDomain: "p.example.com",
      statusPageVisible: true,
      scanEnabled: false,
    };
    const { SourceType } = await import("@deploykit/shared");
    settings.sourceType = SourceType.options.find((o) => o !== "github");
    expect(await operator().update({ id: appId, ...settings })).toMatchObject(settings);
    expect(await appRow()).toMatchObject(settings);
  });

  it("encrypts, replaces and clears secrets", async () => {
    await operator().update({ id: appId, sourceToken: "ghp_new", webhookSecret: "s".repeat(16) });
    const row = await appRow();
    expect(encryption.decrypt(row.sourceToken!)).toBe("ghp_new");
    expect(encryption.decrypt(row.webhookSecret!)).toBe("s".repeat(16));

    await operator().update({ id: appId, sourceToken: "", webhookSecret: null });
    expect(await appRow()).toMatchObject({ sourceToken: null, webhookSecret: null });

    const logged = JSON.stringify(await audit());
    expect(logged).toContain('"hasNewToken":true');
    expect(logged).not.toMatch(/ghp_new|ssss/);
  });

  it("treats empty as unset", async () => {
    await setApp({ rootDirectory: "a", startCommand: "b", cpuLimit: 200 });
    await operator().update({
      id: appId,
      rootDirectory: null,
      startCommand: "",
      volumes: [],
      cpuLimit: null,
    });
    expect(await appRow()).toMatchObject({
      rootDirectory: null,
      startCommand: null,
      volumes: null,
      cpuLimit: null,
    });
  });

  it("connects to a GitHub App, dropping the token, and disconnects", async () => {
    await operator().update({
      id: appId,
      githubInstallationId: installationId,
      githubRepoId: 42,
      sourceToken: "ignored",
    });
    expect(await appRow()).toMatchObject({
      githubInstallationId: installationId,
      githubRepoId: 42,
      githubRepoFullName: "acme/shop",
      repositoryUrl: "https://github.com/acme/shop",
      branch: "main",
      sourceToken: null,
    });

    await operator().update({ id: appId, githubRepoId: null, sourceToken: "ghp_again" });
    const row = await appRow();
    expect(row).toMatchObject({
      githubInstallationId: null,
      githubRepoId: null,
      githubRepoFullName: null,
      repositoryUrl: "https://github.com/acme/shop",
    });
    expect(encryption.decrypt(row.sourceToken!)).toBe("ghp_again");
  });
});

describe("updateEnvVars", () => {
  it("replaces them all, encrypted, and logs only their names", async () => {
    const updated = await operator().updateEnvVars({ id: appId, envVars: { A: "hush", B: "2" } });
    const row = await appRow();
    expect(encryption.decryptEnvVars(row.envVars!)).toEqual({ A: "hush", B: "2" });
    expect(updated).toMatchObject({ id: appId, name: "api" });

    const logged = await audit();
    expect(logged).toMatchObject([
      { action: "application.update_env", resourceId: appId, metadata: { keys: ["A", "B"] } },
    ]);
    expect(JSON.stringify(logged)).not.toContain("hush");
  });

  it("returns no secret, not even encrypted", async () => {
    const updated = await operator().updateEnvVars({ id: appId, envVars: {} });
    expect(Object.keys(updated).sort()).toEqual(publicKeys(await appRow()));
    expect(JSON.stringify(updated)).not.toContain("CIPHER");
  });
});

describe("delete", () => {
  it("removes it and its previews: every replica, the maintenance page and the row", async () => {
    expect(await as("viewerAsAdmin").application.delete({ id: appId })).toEqual({ success: true });
    expect(h.docker).toEqual([
      ["local", "removeServiceContainers", previewId],
      ["local", "stopAndRemove", `dk-maint-${previewId}`],
      ["local", "removeServiceContainers", appId],
      ["local", "stopAndRemove", `dk-maint-${appId}`],
    ]);
    expect(await appRow()).toBeUndefined();
    expect(await appRow(previewId)).toBeUndefined();
    expect(await appRow(bareId)).toBeDefined();
    expect(await db.$count(domains)).toBe(0);
    expect(await audit()).toMatchObject([
      {
        action: "application.delete",
        resourceId: appId,
        resourceName: "api",
        metadata: { previewsDeleted: 1 },
      },
    ]);
  });

  it("deletes the row even when the containers cannot be removed", async () => {
    h.answers.removeServiceContainers = h.answers.stopAndRemove = () => {
      throw new Error("docker is down");
    };
    expect(await outcome(as("viewerAsAdmin").application.delete({ id: appId }))).toBe("ok");
    expect(h.docker).toHaveLength(4);
    expect(await appRow()).toBeUndefined();
    expect(await appRow(previewId)).toBeUndefined();
  });
});

describe("domains", () => {
  it("adds one", async () => {
    const added = await operator().addDomain({
      serviceId: appId,
      domain: "WWW.Example.com",
      port: 80,
    });
    expect(added).toMatchObject({
      applicationId: appId,
      domain: "www.example.com",
      port: 80,
      https: true,
      certificateResolver: "letsencrypt",
    });
    expect(await db.select().from(domains).where(eq(domains.id, added.id))).toEqual([added]);
    expect(h.docker).toEqual([]);
    expect(await audit()).toMatchObject([
      {
        action: "application.add_domain",
        resourceId: appId,
        resourceName: "api",
        metadata: { domain: "www.example.com", https: true },
      },
    ]);
  });

  it("removes one", async () => {
    expect(await operator().removeDomain({ domainId })).toEqual({ success: true });
    expect(await db.$count(domains)).toBe(0);
    expect(h.docker).toEqual([]);
    expect(await audit()).toMatchObject([
      {
        action: "application.remove_domain",
        resourceId: appId,
        resourceName: "api",
        metadata: { domain: "shop.example.com" },
      },
    ]);
  });

  it("succeeds when there is nothing to remove", async () => {
    expect(await operator().removeDomain({ domainId: MISSING })).toEqual({ success: true });
    expect(await audit()).toMatchObject([{ resourceId: null, resourceName: null }]);
  });

  it("keeps an application in maintenance closed on every domain it has", async () => {
    await setApp({ maintenanceEnabled: true });
    const added = await operator().addDomain({
      serviceId: appId,
      domain: "b.example.com",
      port: 80,
    });
    await operator().removeDomain({ domainId });
    await operator().removeDomain({ domainId: added.id });

    expect(dockerCalls()).toEqual(["createAndStart", "createAndStart", "stopAndRemove"]);
    const hosts = h.docker.map(([, , options]) =>
      ["shop", "b"].filter((s) => JSON.stringify(options).includes(`${s}.example.com`)),
    );
    expect(hosts).toEqual([["shop", "b"], ["b"], []]);
  });
});

describe("deploy and deployBranch", () => {
  it("queues a deployment", async () => {
    const deployment = await operator().deploy({ id: appId });
    expect(deployment).toMatchObject({
      applicationId: appId,
      status: "queued",
      commitMessage: null,
    });
    expect(await deploymentsOf(appId)).toContainEqual(deployment);
    expect((await appRow()).status).toBe("building");
    expect(h.queued.mock.calls).toEqual([
      ["deploy", { deploymentId: deployment.id, applicationId: appId }, { jobId: deployment.id }],
    ]);
    expect(await audit()).toMatchObject([
      {
        action: "application.deploy",
        resourceId: appId,
        resourceName: "api",
        metadata: { deploymentId: deployment.id, branch: "main" },
      },
    ]);
  });

  it("queues another branch without changing the application's", async () => {
    const deployment = await operator().deployBranch({ id: appId, branch: "feat/x_1.0" });
    expect(deployment).toMatchObject({ commitMessage: "Manual deploy from branch: feat/x_1.0" });
    expect(await appRow()).toMatchObject({ status: "building", branch: "main" });
    expect(h.queued.mock.calls).toEqual([
      [
        "deploy",
        { deploymentId: deployment.id, applicationId: appId, branch: "feat/x_1.0" },
        { jobId: deployment.id },
      ],
    ]);
    expect(await audit()).toMatchObject([
      { metadata: { deploymentId: deployment.id, branch: "feat/x_1.0", manual: true } },
    ]);
  });

  it("refuses a branch it cannot deploy", async () => {
    expect(await outcome(operator().deployBranch({ id: appId, branch: "x; rm -rf /" }))).toBe(
      "BAD_REQUEST: Invalid branch name",
    );
    expect(await outcome(operator().deployBranch({ id: bareId, branch: "dev" }))).toBe(
      "BAD_REQUEST: Application has no repository URL configured",
    );
    expect(h.queued).not.toHaveBeenCalled();
  });

  it.each(["queued", "building", "deploying"])("waits for one that is %s", async (status) => {
    await db.insert(deployments).values({ applicationId: appId, status });
    expect(await outcome(operator().deploy({ id: appId }))).toBe(BUSY);
    expect(await outcome(operator().deployBranch({ id: appId, branch: "dev" }))).toBe(BUSY);
    expect(await outcome(operator().rollback({ applicationId: appId, deploymentId }))).toBe(BUSY);
    expect(h.queued).not.toHaveBeenCalled();
    expect((await appRow()).status).toBe("running");
  });

  it("does not wait for one abandoned half an hour ago", async () => {
    const createdAt = new Date(Date.now() - 31 * 60_000);
    await db.insert(deployments).values({ applicationId: appId, status: "building", createdAt });
    expect(await outcome(operator().deploy({ id: appId }))).toBe("ok");
  });
});

describe("rollback", () => {
  const rollback = () => operator().rollback({ applicationId: appId, deploymentId });

  it("runs the old image again, on the application's domains", async () => {
    await setApp({ replicas: 3, cpuLimit: 500, memoryLimit: 256 });
    const seen: unknown[] = [];
    h.answers.deployApp = async () => {
      seen.push(h.lock.held?.split("=")[0], (await appRow()).status);
      return "new-container";
    };
    const deployment = await rollback();

    expect(deployment).toMatchObject({
      applicationId: appId,
      status: "deploying",
      imageName: "dk-api:old",
      commitHash: SHA,
      commitMessage: `Rollback to ${SHA}`,
    });
    // While it works, the lock is held and the application says so.
    expect(seen).toEqual([`lock:deploy:${appId}`, "deploying"]);
    expect(h.lock.held).toBeNull();

    expect(h.docker).toEqual([
      ["local", "hasImage", "dk-api:old"],
      ["local", "removeServiceContainers", appId],
      ["local", "getImageVolumes", "dk-api:old"],
      [
        "local",
        "deployApp",
        {
          name: "dk-api",
          image: "dk-api:old",
          env: ["KEY=value"],
          port: 3000,
          domains: [{ domain: "shop.example.com", https: true, port: 3000 }],
          volumes: ["dk-api-files:/files", "dk-api-var-data:/var/data"],
          labels: {
            "deploykit.managed": "true",
            "deploykit.project": projectId,
            "deploykit.service": appId,
            "deploykit.deployment": deployment.id,
            "deploykit.rollback": "true",
          },
          skipPull: true,
          replicas: 3,
          cpuMillicores: 500,
          memoryMb: 256,
        },
      ],
    ]);
    expect(await appRow()).toMatchObject({
      status: "running",
      containerId: "new-container",
      containerImage: "dk-api:old",
    });
    const [stored] = await db.select().from(deployments).where(eq(deployments.id, deployment.id));
    expect(stored).toMatchObject({ status: "success", finishedAt: expect.any(Date) });
    expect(h.emitted).toEqual([
      ["service", appId, "deploying"],
      [
        "deploy",
        deployment.id,
        "success",
        { applicationId: appId, containerId: "new-container", rollback: true },
      ],
      ["service", appId, "running"],
    ]);
    expect(await audit()).toMatchObject([
      {
        action: "application.deploy",
        resourceName: "api",
        metadata: {
          rollback: true,
          targetDeploymentId: deploymentId,
          image: "dk-api:old",
          domainsRestored: 1,
        },
      },
    ]);
  });

  it("publishes the port itself without a domain", async () => {
    await db.delete(domains);
    await setApp({ volumes: null, envVars: null });
    h.answers.getImageVolumes = () => {
      throw new Error("cannot inspect");
    };
    const deployment = await rollback();
    expect(h.docker.at(-1)).toEqual([
      "local",
      "createAndStart",
      {
        name: "dk-api",
        image: "dk-api:old",
        env: [],
        networkName: "deploykit-network",
        ports: [{ host: 3000, container: 3000 }],
        volumes: undefined,
        labels: expect.objectContaining({ "deploykit.deployment": deployment.id }),
        skipPull: true,
        cpuMillicores: undefined,
        memoryMb: undefined,
      },
    ]);
  });

  it("publishes nothing with neither domain nor port", async () => {
    await db.delete(domains);
    await setApp({ port: null });
    await rollback();
    expect(h.docker.at(-1)![2]).toMatchObject({ ports: [] });
  });

  it("goes on when the current containers cannot be removed", async () => {
    h.answers.removeServiceContainers = () => {
      throw new Error("gone");
    };
    expect(await outcome(rollback())).toBe("ok");
  });

  it("names the deployment when there is no commit", async () => {
    await db.update(deployments).set({ commitHash: null });
    expect(await rollback()).toMatchObject({
      commitHash: null,
      commitMessage: `Rollback to ${deploymentId.slice(0, 8)}`,
    });
  });

  it("refuses without an image to go back to", async () => {
    const gone = "BAD_REQUEST: Target deployment has no image — it may have been cleaned up";
    h.answers.hasImage = () => false;
    expect(await outcome(rollback())).toBe(
      'BAD_REQUEST: Image "dk-api:old" no longer exists on this server. ' +
        "It may have been cleaned up. Re-deploy from source to restore.",
    );
    expect(
      await outcome(operator().rollback({ applicationId: appId, deploymentId: MISSING })),
    ).toBe(gone);
    await db.update(deployments).set({ imageName: null });
    expect(await outcome(rollback())).toBe(gone);
    expect(await db.$count(deployments)).toBe(1);
  });

  it("does not run the image of another application's deployment", async () => {
    const [other] = await db.insert(projects).values({ name: "Other" }).returning();
    const [foreign] = await db
      .insert(applications)
      .values({ projectId: other!.id, name: "foreign" })
      .returning();
    const [secret] = await db
      .insert(deployments)
      .values({ applicationId: foreign!.id, status: "success", imageName: "dk-foreign:1" })
      .returning();
    // The same answer as for one that does not exist: its id reveals nothing.
    expect(
      await outcome(operator().rollback({ applicationId: appId, deploymentId: secret!.id })),
    ).toBe("BAD_REQUEST: Target deployment has no image — it may have been cleaned up");
    expect(h.docker).toEqual([]);
    expect(await deploymentsOf(appId)).toHaveLength(1);
  });

  it("looks for the image on a remote server too", async () => {
    const [server] = await db
      .insert(servers)
      .values({ name: "remote", host: "192.0.2.1" } as any)
      .returning();
    await setApp({ serverId: server!.id });
    h.answers.hasImage = () => false;
    expect(await outcome(rollback())).toMatch(/^BAD_REQUEST: .* no longer exists on this server/);
    h.docker.length = 0;
    h.answers.hasImage = () => true;
    await rollback();
    expect(dockerCalls()).toEqual([
      "hasImage",
      "removeServiceContainers",
      "getImageVolumes",
      "deployApp",
    ]);
    expect(h.docker.every(([where]) => where === "remote")).toBe(true);
  });

  it("does not overlap a deployment that holds the lock", async () => {
    h.lock.taken = true;
    expect(await outcome(rollback())).toBe(BUSY);
    expect(await db.$count(deployments)).toBe(1);
  });

  it("records a failure and frees the lock", async () => {
    h.answers.deployApp = () => {
      throw new Error("port in use");
    };
    expect(await outcome(rollback())).toBe("INTERNAL_SERVER_ERROR: port in use");
    const failed = (await deploymentsOf(appId)).find((d) => d.id !== deploymentId)!;
    expect(failed).toMatchObject({
      status: "failed",
      errorMessage: "port in use",
      finishedAt: expect.any(Date),
    });
    expect(await appRow()).toMatchObject({ status: "error", containerId: "app-container" });
    expect(h.emitted.slice(1)).toEqual([
      ["deploy", failed.id, "failed", { applicationId: appId, error: "port in use" }],
      ["service", appId, "error"],
    ]);
    expect(h.lock.held).toBeNull();
    expect(await audit()).toEqual([]);
  });
});

describe("start and stop", () => {
  it.each([
    ["start", "startServiceContainers", "running"],
    ["stop", "stopServiceContainers", "stopped"],
  ] as const)("%s", async (action, method, status) => {
    await setApp({ status: "idle" });
    expect(await operator()[action]({ id: appId })).toEqual({ success: true });
    expect(h.docker).toEqual([["local", method, appId]]);
    expect((await appRow()).status).toBe(status);
    expect(await audit()).toMatchObject([
      { action: `application.${action}`, resourceId: appId, resourceName: "api" },
    ]);
  });

  it.each(["start", "stop"] as const)("%s keeps the status when Docker fails", async (action) => {
    await setApp({ status: "idle" });
    h.answers[`${action}ServiceContainers`] = () => {
      throw new Error("docker is down");
    };
    expect(await outcome(operator()[action]({ id: appId }))).toBe(
      "INTERNAL_SERVER_ERROR: docker is down",
    );
    expect((await appRow()).status).toBe("idle");
    expect(await outcome(operator()[action]({ id: bareId }))).toBe(
      `BAD_REQUEST: No container to ${action}`,
    );
    expect(await audit()).toEqual([]);
  });
});

describe("setMaintenance", () => {
  it("closes and reopens the application, remembering the message", async () => {
    const closed = await operator().setMaintenance({
      id: appId,
      enabled: true,
      message: "  Back at 5  ",
    });
    expect(closed).toMatchObject({ maintenanceEnabled: true, maintenanceMessage: "Back at 5" });
    expect(Object.keys(closed).sort()).toEqual(publicKeys(await appRow()));
    const [, method, options] = h.docker[0] as [string, string, any];
    expect(method).toBe("createAndStart");
    expect(options.name).toBe(`dk-maint-${appId}`);
    const [html] = options.env.map((e: string) => atob(e.slice(e.indexOf("=") + 1)));
    expect(html).toContain("Back at 5");

    const open = await operator().setMaintenance({ id: appId, enabled: false, message: "x" });
    expect(open).toMatchObject({ maintenanceEnabled: false, maintenanceMessage: "Back at 5" });
    expect(h.docker[1]).toEqual(["local", "stopAndRemove", `dk-maint-${appId}`]);
    expect((await audit()).map((a) => a.action)).toEqual([
      "application.maintenance_enable",
      "application.maintenance_disable",
    ]);

    await operator().setMaintenance({ id: appId, enabled: true, message: "" });
    expect((await appRow()).maintenanceMessage).toBeNull();
  });

  it("needs a domain to answer on", async () => {
    expect(await outcome(operator().setMaintenance({ id: bareId, enabled: true }))).toBe(
      "BAD_REQUEST: Add a domain first — maintenance mode answers on the app's domains",
    );
    expect(await outcome(operator().setMaintenance({ id: bareId, enabled: false }))).toBe("ok");
  });

  it("does not claim to be closed when the page could not start", async () => {
    h.answers.createAndStart = () => {
      throw new Error("no nginx");
    };
    expect(await outcome(operator().setMaintenance({ id: appId, enabled: true }))).toBe(
      "INTERNAL_SERVER_ERROR: no nginx",
    );
    expect((await appRow()).maintenanceEnabled).toBe(false);
    expect(await audit()).toEqual([]);
  });
});

describe("logs, stats and instances", () => {
  it("reads them from Docker", async () => {
    expect(await operator().logs({ id: appId })).toEqual({ logs: "some logs" });
    expect(await operator().logs({ id: appId, tail: 5 })).toEqual({ logs: "some logs" });
    expect(await operator().stats({ id: appId })).toEqual({ cpu: 1 });
    expect(await operator().instances({ id: appId })).toEqual([
      { id: "c", name: "dk-api", state: "running" },
    ]);
    expect(h.docker).toEqual([
      ["local", "getLogs", "app-container", 100],
      ["local", "getLogs", "app-container", 5],
      ["local", "getStats", "app-container"],
      ["local", "listServiceContainers", appId],
    ]);
  });

  it("are empty when nothing was deployed or Docker fails", async () => {
    expect(await operator().logs({ id: bareId })).toEqual({ logs: "" });
    expect(await operator().stats({ id: bareId })).toBeNull();
    expect(h.docker).toEqual([]);

    h.answers = new Proxy({}, { get: () => () => Promise.reject(new Error("docker is down")) });
    expect(await operator().logs({ id: appId })).toEqual({ logs: "" });
    expect(await operator().stats({ id: appId })).toBeNull();
    expect(await operator().instances({ id: appId })).toEqual([]);
  });
});

describe("deployments", () => {
  it("lists the newest twenty", async () => {
    await db.insert(deployments).values(
      Array.from({ length: 21 }, (_, i) => ({
        applicationId: appId,
        commitMessage: `${i}`,
        buildLogs: "log",
        createdAt: new Date(2026, 5, 1, 0, i),
      })),
    );
    const list = await operator().deployments({ id: appId });
    expect(list.map((d) => d.commitMessage)).toEqual(
      Array.from({ length: 20 }, (_, i) => `${20 - i}`),
    );
    expect(list[0]).toMatchObject({ applicationId: appId, buildLogs: "log" });
  });
});

describe("previews", () => {
  it("lists them newest first, with their latest deployment and no secrets", async () => {
    const [newer] = await db
      .insert(applications)
      .values({
        projectId,
        name: "api-pr6",
        isPreview: true,
        parentApplicationId: appId,
        createdAt: new Date(Date.now() + 60_000),
      })
      .returning();
    await db.insert(applications).values({ projectId, name: "x", parentApplicationId: appId });
    await db.insert(deployments).values([
      { applicationId: previewId, commitMessage: "old", createdAt: new Date("2026-01-01") },
      { applicationId: previewId, commitMessage: "new", createdAt: new Date("2026-01-02") },
    ]);
    await db.insert(domains).values({ applicationId: previewId, domain: "p.example.com", port: 1 });

    const list = await operator().listPreviews({ parentId: appId });
    expect(list.map((p) => p.id)).toEqual([newer!.id, previewId]);
    expect(list[1]).toMatchObject({
      hasSourceToken: true,
      domains: [{ domain: "p.example.com" }],
      deployments: [{ commitMessage: "new" }],
    });
    expect(list[1]!.deployments).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain("CIPHER");
  });

  it("deletes one, container and all", async () => {
    expect(await operator().deletePreview({ id: previewId })).toEqual({ success: true });
    expect(h.docker).toEqual([["local", "stopAndRemove", "preview-container"]]);
    expect(await appRow(previewId)).toBeUndefined();
    expect(await audit()).toMatchObject([
      {
        action: "application.delete",
        resourceId: previewId,
        resourceName: "api-pr5",
        metadata: { preview: true, prNumber: 5 },
      },
    ]);
  });

  it("deletes one whose container is gone, or never was", async () => {
    h.answers.stopAndRemove = () => {
      throw new Error("no such container");
    };
    expect(await outcome(operator().deletePreview({ id: previewId }))).toBe("ok");
    const [undeployed] = await db
      .insert(applications)
      .values({ projectId, name: "p", isPreview: true })
      .returning();
    h.docker.length = 0;
    expect(await outcome(operator().deletePreview({ id: undeployed!.id }))).toBe("ok");
    expect(h.docker).toEqual([]);
  });

  it("does not delete an ordinary application", async () => {
    expect(await outcome(as("globalAdmin").application.deletePreview({ id: appId }))).toBe(
      "NOT_FOUND: Preview not found",
    );
    expect(await appRow()).toBeDefined();
  });
});
