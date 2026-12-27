import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { templateSpecSchema } from "@deploykit/shared";

import {
  auditLogs,
  composeDomains,
  composeServices,
  deployments,
  projectMembers,
  projects,
  servers,
  users,
} from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `compose.*` promises its clients, checked through the real appRouter
 * on a real database. Written against the router as it was before the module
 * existed, so it knows nothing of its layers.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  return {
    db: undefined as any,
    /** Every Docker and Compose call, as [server, method, ...arguments]. */
    calls: [] as unknown[][],
    answers: {} as Record<string, (...args: any[]) => unknown>,
    queued: vi.fn(),
    template: null as unknown,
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
  createQueue: (name: string) => ({ "compose-deploy": { add: h.queued } })[name] ?? {},
}));
function recorder(serverId?: string | null): any {
  return new Proxy(
    {},
    {
      get: (_, method: string) =>
        method === "then"
          ? undefined
          : async (...args: unknown[]) => {
              h.calls.push([serverId ? "remote" : "local", method, ...args]);
              return h.answers[method]?.(...args);
            },
    },
  );
}
vi.mock("../../../src/shared/infrastructure/docker/docker-for-server", () => ({
  getDockerForServer: async (id?: string | null) => ({ docker: recorder(id) }),
}));
vi.mock("../../../src/shared/infrastructure/compose/compose-for-server", () => ({
  getComposeRunnerForServer: async (id?: string | null) => ({ runner: recorder(id) }),
}));
vi.mock("../../../src/modules/compose/infrastructure/catalogue/template-catalog", async (orig) => ({
  ...(await orig<
    typeof import("../../../src/modules/compose/infrastructure/catalogue/template-catalog")
  >()),
  getTemplate: async (id: string) => (id === "blog" ? h.template : null),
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
const FILE = "services:\n  web:\n    image: nginx\n  db:\n    image: postgres\n";
const OTHER_FILE = "services:\n  api:\n    image: node\n";
const ENV = { DB_PASSWORD: "s3cret" };
const MOUNTS = [{ filePath: "app.conf", content: "key=s3cret-mount" }];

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
let stackId: string;
let domainId: string;
/** In a project nobody is a member of. */
let foreignId: string;

const as = (who: Who, apiToken: unknown = null) =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: apiToken as any,
  }).compose;
type Caller = ReturnType<typeof as>;
/** The least powerful user who may do almost everything here. */
const operator = () => as("viewerAsOperator");

const audit = () => db.select().from(auditLogs).orderBy(auditLogs.createdAt);
const row = async (id = stackId) =>
  (await db.select().from(composeServices).where(eq(composeServices.id, id)))[0]!;
const setStack = (values: Partial<typeof composeServices.$inferInsert>, id = stackId) =>
  db.update(composeServices).set(values).where(eq(composeServices.id, id));
const onRemoteServer = async () => {
  const [server] = await db
    .insert(servers)
    .values({ name: "remote", host: "192.0.2.1" })
    .returning();
  await setStack({ serverId: server!.id });
  return server!;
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
const everything = async () => ({
  stacks: await db.select().from(composeServices).orderBy(composeServices.id),
  domains: await db.select().from(composeDomains),
  deployments: await db.select().from(deployments),
});

beforeEach(async () => {
  h.calls.length = 0;
  h.answers = {
    listServiceContainers: () => [{ id: "c1", name: "dk-shop-web-1", state: "running" }],
    getLogs: () => "hello",
  };
  h.queued.mockReset().mockResolvedValue(undefined);
  h.template = {
    compose: FILE,
    spec: templateSpecSchema.parse({
      id: "blog",
      name: "Blog",
      version: "1.2",
      description: "A blog",
      variables: { host: "${domain}", secret: "${password:20}" },
      domains: [{ service: "web", port: 80, host: "${host}", path: "/x" }],
      env: { SECRET: "${secret}", HOST: "${host}" },
      mounts: [{ filePath: "a.conf", content: "s=${secret}" }],
    }),
  };
  delete process.env.PUBLIC_IP;
  process.env.TEMPLATES_BASE_DOMAIN = "apps.example.com";

  await db.execute(
    sql`truncate table users, projects, audit_logs, servers restart identity cascade`,
  );
  const [project, foreign] = await db
    .insert(projects)
    .values([{ name: "Shop" }, { name: "Foreign" }])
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
  const [stack, other] = await db
    .insert(composeServices)
    .values([
      {
        projectId,
        name: "shop",
        composeFile: FILE,
        envVars: encryption.encryptEnvVars(ENV),
        mounts: MOUNTS,
        createdAt: new Date("2026-01-01"),
      },
      { projectId: foreign!.id, name: "foreign", composeFile: FILE },
    ])
    .returning();
  stackId = stack!.id;
  foreignId = other!.id;
  const [domain] = await db
    .insert(composeDomains)
    .values({ composeServiceId: stackId, serviceName: "web", domain: "shop.test", port: 80 })
    .returning();
  domainId = domain!.id;
});

const UNAUTHENTICATED = "UNAUTHORIZED: Not authenticated";
const NOT_FOUND = "NOT_FOUND: Compose service not found";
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
const operators = access({ outsider: NOT_FOUND, viewer: NEEDS_OPERATOR });
const creators = access({ outsider: NEEDS_OPERATOR, viewer: NEEDS_OPERATOR });

const ACCESS: Record<
  string,
  { call: (c: Caller) => Promise<unknown>; expected: Record<Who, string> }
> = {
  list: {
    call: (c) => c.list({ projectId }),
    expected: access({ outsider: "NOT_FOUND: Project not found" }),
  },
  byId: { call: (c) => c.byId({ id: stackId }), expected: members },
  containers: { call: (c) => c.containers({ id: stackId }), expected: members },
  containerLogs: {
    call: (c) => c.containerLogs({ id: stackId, containerId: "c1" }),
    expected: members,
  },
  deployments: { call: (c) => c.deployments({ id: stackId }), expected: members },
  create: {
    call: (c) => c.create({ projectId, name: "new", composeFile: FILE }),
    expected: creators,
  },
  deployFromTemplate: {
    call: (c) => c.deployFromTemplate({ projectId, name: "new", templateId: "blog" }),
    expected: creators,
  },
  updateComposeFile: {
    call: (c) => c.updateComposeFile({ id: stackId, composeFile: OTHER_FILE }),
    expected: operators,
  },
  updateEnvVars: {
    call: (c) => c.updateEnvVars({ id: stackId, envVars: {} }),
    expected: operators,
  },
  addDomain: {
    call: (c) => c.addDomain({ id: stackId, serviceName: "web", domain: "b.test", port: 1 }),
    expected: operators,
  },
  removeDomain: { call: (c) => c.removeDomain({ domainId }), expected: operators },
  deploy: { call: (c) => c.deploy({ id: stackId }), expected: operators },
  stop: { call: (c) => c.stop({ id: stackId }), expected: operators },
  start: { call: (c) => c.start({ id: stackId }), expected: operators },
  restart: { call: (c) => c.restart({ id: stackId }), expected: operators },
  delete: {
    call: (c) => c.delete({ id: stackId }),
    expected: access({ outsider: NOT_FOUND, viewer: NEEDS_ADMIN, operator: NEEDS_ADMIN }),
  },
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
      expect(h.queued).not.toHaveBeenCalled();
      expect(await everything()).toEqual(before);
    });
  }

  it("covers every procedure of the router", () => {
    const names = Object.keys((appRouter as any)._def.procedures)
      .filter((n) => n.startsWith("compose."))
      .map((n) => n.slice("compose.".length));
    expect(Object.keys(ACCESS).sort()).toEqual(names.sort());
  });

  it("lets a read token query but not mutate", async () => {
    const c = as("globalAdmin", { id: MISSING, name: "agent", scope: "read" });
    expect(await outcome(c.byId({ id: stackId }))).toBe("ok");
    expect(await outcome(c.stop({ id: stackId }))).toBe("FORBIDDEN: This API token is read-only");
  });

  it("refuses what does not exist", async () => {
    const c = as("globalAdmin");
    const id = MISSING;
    expect(await outcome(c.byId({ id }))).toBe(NOT_FOUND);
    expect(await outcome(c.containers({ id }))).toBe(NOT_FOUND);
    expect(await outcome(c.containerLogs({ id, containerId: "c1" }))).toBe(NOT_FOUND);
    expect(await c.deployments({ id })).toEqual([]);
    expect(await outcome(c.updateComposeFile({ id, composeFile: FILE }))).toBe(NOT_FOUND);
    expect(await outcome(c.updateEnvVars({ id, envVars: {} }))).toBe(NOT_FOUND);
    expect(await outcome(c.deploy({ id }))).toBe(NOT_FOUND);
    expect(await outcome(c.start({ id }))).toBe(NOT_FOUND);
    expect(await outcome(c.delete({ id }))).toBe(NOT_FOUND);
    expect(await outcome(c.removeDomain({ domainId: id }))).toBe("NOT_FOUND: Domain not found");
    expect(
      await outcome(c.deployFromTemplate({ projectId, name: "new", templateId: "nope" })),
    ).toBe("NOT_FOUND: Template not found");
    expect(await audit()).toEqual([]);
  });
});

describe("list", () => {
  it("lists one project, or every one the caller may see, newest first", async () => {
    const [newer] = await db
      .insert(composeServices)
      .values({ projectId, name: "newer", composeFile: FILE, createdAt: new Date("2026-02-01") })
      .returning();
    const ids = async (who: Who, input = {}) => (await as(who).list(input)).map((s) => s.id);
    expect(await ids("viewerAsViewer", { projectId })).toEqual([newer!.id, stackId]);
    expect(await ids("viewerAsViewer")).toEqual([newer!.id, stackId]);
    expect(await ids("globalAdmin")).toEqual([foreignId, newer!.id, stackId]);
    expect(await ids("outsiderOperator")).toEqual([]);
  });

  it("includes the domains", async () => {
    const [stack] = await as("viewerAsViewer").list({ projectId });
    expect(stack).toMatchObject({
      name: "shop",
      status: "idle",
      sourceType: "template",
      domains: [{ domain: "shop.test", serviceName: "web" }],
    });
  });
});

describe("what a stack is made of", () => {
  const SECRET_KEYS = ["envVars", "composeFile", "mounts"];

  it("is not in lists, nor returned by create", async () => {
    for (const who of ["viewerAsViewer", "globalAdmin"] as const) {
      for (const input of [{ projectId }, {}]) {
        for (const stack of await as(who).list(input)) {
          expect(Object.keys(stack).filter((k) => SECRET_KEYS.includes(k))).toEqual([]);
        }
      }
    }
    const created = await operator().create({ projectId, name: "new", composeFile: FILE });
    expect(Object.keys(created).filter((k) => SECRET_KEYS.includes(k))).toEqual([]);
  });

  it("is shown to an operator by byId", async () => {
    const server = await onRemoteServer();
    const { envVars: _e, ...stored } = await row();
    expect(await operator().byId({ id: stackId })).toEqual({
      ...stored,
      envVars: ENV,
      canViewEnv: true,
      projectRole: "operator",
      services: ["web", "db"],
      domains: await db.select().from(composeDomains),
      server,
    });
  });

  it("is hidden from a viewer by byId", async () => {
    const shown = await as("operatorAsViewer").byId({ id: stackId });
    expect(shown).toMatchObject({
      name: "shop",
      composeFile: null,
      mounts: null,
      canViewEnv: false,
      projectRole: "viewer",
      services: ["web", "db"],
      server: null,
    });
    expect(shown.envVars).toEqual({});
    expect(JSON.stringify(shown)).not.toContain("s3cret");
  });

  it("may have no environment", async () => {
    await setStack({ envVars: null });
    expect((await operator().byId({ id: stackId })).envVars).toEqual({});
  });
});

describe("containers", () => {
  it("come from the stack's server, or are none", async () => {
    await onRemoteServer();
    expect(await as("viewerAsViewer").containers({ id: stackId })).toEqual([
      { id: "c1", name: "dk-shop-web-1", state: "running" },
    ]);
    expect(h.calls).toEqual([["remote", "listServiceContainers", stackId]]);
    h.answers.listServiceContainers = () => {
      throw new Error("docker is down");
    };
    expect(await operator().containers({ id: stackId })).toEqual([]);
  });

  it("have logs", async () => {
    const logs = (input = {}) =>
      operator().containerLogs({ id: stackId, containerId: "c1", ...input });
    expect(await logs()).toEqual({ logs: "hello" });
    expect(h.calls[1]).toEqual(["local", "getLogs", "c1", 200]);
    await logs({ tail: 5 });
    expect(h.calls[3]).toEqual(["local", "getLogs", "c1", 5]);
    h.answers.getLogs = () => {
      throw new Error("gone");
    };
    expect(await logs()).toEqual({ logs: "" });
  });

  it("of anything else are not readable", async () => {
    expect(
      await outcome(as("globalAdmin").containerLogs({ id: stackId, containerId: "postgres" })),
    ).toBe("NOT_FOUND: Container not found in this stack");
    expect(h.calls.map(([, method]) => method)).toEqual(["listServiceContainers"]);
  });
});

describe("deployments", () => {
  it("are listed newest first, without logs", async () => {
    await db.insert(deployments).values([
      { composeServiceId: stackId, status: "success", createdAt: new Date("2026-01-01") },
      { composeServiceId: stackId, status: "failed", createdAt: new Date("2026-01-02") },
      { composeServiceId: foreignId, status: "queued" },
    ]);
    const listed = await as("viewerAsViewer").deployments({ id: stackId });
    expect(listed.map((d) => d.status)).toEqual(["failed", "success"]);
    expect(Object.keys(listed[0]!).sort()).toEqual(
      ["id", "status", "errorMessage", "startedAt", "finishedAt", "createdAt"].sort(),
    );
    expect(await operator().deployments({ id: stackId, limit: 1 })).toHaveLength(1);
  });

  it.each(["up", "redeploy"] as const)("are queued (%s)", async (mode) => {
    const { deploymentId } = await operator().deploy({ id: stackId, mode });
    expect(await db.select().from(deployments)).toMatchObject([
      { id: deploymentId, composeServiceId: stackId, applicationId: null, status: "queued" },
    ]);
    expect(h.queued.mock.calls).toEqual([
      ["deploy", { deploymentId, composeServiceId: stackId, mode }],
    ]);
    expect(await audit()).toMatchObject([
      { action: "compose.deploy", resourceName: "shop", metadata: { mode } },
    ]);
  });

  it.each(["queued", "building", "deploying"])("wait for one that is %s", async (status) => {
    await db.insert(deployments).values({ composeServiceId: stackId, status });
    expect(await outcome(operator().deploy({ id: stackId }))).toBe(
      "CONFLICT: A deployment of this stack is already in progress",
    );
    expect(h.queued).not.toHaveBeenCalled();
    expect(await audit()).toEqual([]);
  });

  it("do not wait for one abandoned long ago", async () => {
    const createdAt = new Date(Date.now() - 31 * 60 * 1000);
    await db.insert(deployments).values({ composeServiceId: stackId, status: "queued", createdAt });
    expect(await outcome(operator().deploy({ id: stackId }))).toBe("ok");
  });
});

describe("create", () => {
  it("stores the stack without deploying it", async () => {
    const created = await operator().create({ projectId, name: "new", composeFile: FILE });
    const stored = await row(created.id);
    expect(created).toMatchObject({ id: stored.id, name: "new", projectId, status: "idle" });
    expect(stored).toMatchObject({
      sourceType: "raw",
      composeFile: FILE,
      envVars: null,
      mounts: null,
      serverId: null,
      templateId: null,
      templateVersion: null,
      statusPageVisible: false,
    });
    expect(h.queued).not.toHaveBeenCalled();
    expect(await audit()).toMatchObject([
      {
        action: "compose.create",
        resourceType: "compose",
        resourceId: created.id,
        resourceName: "new",
        metadata: { projectId, sourceType: "raw" },
      },
    ]);
  });

  it.each([
    ["a: [", /^BAD_REQUEST: Invalid YAML/],
    ["# nothing", /^BAD_REQUEST: Compose file is empty$/],
    ["version: '3'", /^BAD_REQUEST: Compose file has no `services:` block/],
    ["services: {}", /^BAD_REQUEST: Compose file declares no services$/],
  ])("refuses %j, now or later", async (composeFile, message) => {
    const c = operator();
    expect(await outcome(c.create({ projectId, name: "new", composeFile }))).toMatch(message);
    expect(await outcome(c.updateComposeFile({ id: stackId, composeFile }))).toMatch(message);
    expect(await db.$count(composeServices)).toBe(2);
    expect((await row()).composeFile).toBe(FILE);
  });
});

describe("deployFromTemplate", () => {
  const deploy = (input = {}) =>
    operator().deployFromTemplate({ projectId, name: "new", templateId: "blog", ...input });

  it("resolves the template, stores it and queues its deployment", async () => {
    const result = await deploy({ domain: "Blog.Test" });
    const secret = result.secrets.secret!;
    expect(secret).toHaveLength(20);
    const [deployment] = await db.select().from(deployments);
    expect(result).toEqual({
      composeServiceId: deployment!.composeServiceId,
      projectId,
      name: "new",
      deploymentId: deployment!.id,
      domains: [{ host: "blog.test", https: true }],
      secrets: { secret },
    });

    const stored = await row(result.composeServiceId);
    expect(stored).toMatchObject({
      name: "new",
      sourceType: "template",
      templateId: "blog",
      templateVersion: "1.2",
      composeFile: FILE,
      mounts: [{ filePath: "a.conf", content: `s=${secret}` }],
    });
    expect(encryption.decryptEnvVars(stored.envVars!)).toEqual({
      SECRET: secret,
      HOST: "blog.test",
    });
    expect(
      await db
        .select()
        .from(composeDomains)
        .where(eq(composeDomains.composeServiceId, result.composeServiceId)),
    ).toMatchObject([
      {
        serviceName: "web",
        domain: "blog.test",
        port: 80,
        path: "/x",
        https: true,
        certificateResolver: "letsencrypt",
      },
    ]);
    expect(h.queued.mock.calls).toEqual([
      [
        "deploy",
        { deploymentId: deployment!.id, composeServiceId: result.composeServiceId, mode: "up" },
      ],
    ]);
    const logged = await audit();
    expect(logged).toMatchObject([
      {
        action: "compose.create",
        metadata: { projectId, sourceType: "template", templateId: "blog" },
      },
    ]);
    expect(JSON.stringify(logged)).not.toContain(secret);
  });

  it("makes up a domain, without HTTPS where no certificate can be had", async () => {
    const [own] = (await deploy()).domains;
    expect(own!.host).toMatch(/^new-[0-9a-f]{4}\.apps\.example\.com$/);
    expect(own!.https).toBe(true);
    delete process.env.TEMPLATES_BASE_DOMAIN;
    process.env.PUBLIC_IP = "203.0.113.9";
    const [free] = (await deploy({ name: "free" })).domains;
    expect(free!.host).toMatch(/^free-[0-9a-f]{4}\.203\.0\.113\.9\.sslip\.io$/);
    expect(free!.https).toBe(false);
    const stored = await db
      .select()
      .from(composeDomains)
      .where(eq(composeDomains.domain, free!.host));
    expect(stored).toMatchObject([{ https: false }]);
  });

  it("needs a domain only if the template routes something", async () => {
    delete process.env.TEMPLATES_BASE_DOMAIN;
    expect(await outcome(deploy())).toMatch(/^BAD_REQUEST: This template needs a domain/);
    expect(await db.$count(composeServices)).toBe(2);
    (h.template as any).spec.domains = [];
    (h.template as any).spec.mounts = [];
    const result = await deploy();
    expect(result.domains).toEqual([]);
    expect((await row(result.composeServiceId)).mounts).toBeNull();
  });

  it("refuses a malformed template", async () => {
    (h.template as any).spec.env = { A: "${nope}" };
    expect(await outcome(deploy())).toMatch(/^BAD_REQUEST: Template "blog" is malformed: .*nope/);
    (h.template as any).spec.env = {};
    (h.template as any).spec.domains[0].service = "ghost";
    expect(await outcome(deploy())).toBe(
      'BAD_REQUEST: Template routes to service "ghost", which its Compose file does not define',
    );
    (h.template as any).compose = "x: 1";
    expect(await outcome(deploy())).toMatch(/^BAD_REQUEST: Compose file has no/);
    expect(await db.$count(composeServices)).toBe(2);
    expect(h.queued).not.toHaveBeenCalled();
  });
});

describe("updates", () => {
  it("replace the Compose file", async () => {
    const before = await row();
    expect(await operator().updateComposeFile({ id: stackId, composeFile: OTHER_FILE })).toEqual({
      success: true,
    });
    const after = await row();
    expect(after).toEqual({ ...before, composeFile: OTHER_FILE, updatedAt: after.updatedAt });
    expect(await audit()).toMatchObject([{ action: "compose.update", resourceName: "shop" }]);
  });

  it("replace the environment, and audit only its names", async () => {
    const before = await row();
    expect(
      await operator().updateEnvVars({ id: stackId, envVars: { TOKEN: "hidden-value" } }),
    ).toEqual({ success: true });
    const after = await row();
    expect(encryption.decryptEnvVars(after.envVars!)).toEqual({ TOKEN: "hidden-value" });
    expect(after).toEqual({ ...before, envVars: after.envVars, updatedAt: after.updatedAt });
    const logged = await audit();
    expect(logged).toMatchObject([
      { action: "compose.update_env", resourceName: "shop", metadata: { keys: ["TOKEN"] } },
    ]);
    expect(JSON.stringify(logged)).not.toContain("hidden-value");
  });
});

describe("domains", () => {
  it("are added to a service of the stack", async () => {
    const added = await operator().addDomain({
      id: stackId,
      serviceName: "db",
      domain: "DB.test",
      port: 5432,
      path: "/p",
      https: false,
    });
    const [stored] = await db.select().from(composeDomains).where(eq(composeDomains.id, added.id));
    expect(added).toEqual(stored);
    expect(added).toMatchObject({
      composeServiceId: stackId,
      serviceName: "db",
      domain: "db.test",
      port: 5432,
      path: "/p",
      https: false,
      certificateResolver: "letsencrypt",
    });
    expect(await audit()).toMatchObject([
      {
        action: "compose.add_domain",
        resourceName: "shop",
        metadata: { domain: "db.test", serviceName: "db" },
      },
    ]);
  });

  it("are refused for a service it does not have", async () => {
    const input = { id: stackId, serviceName: "ghost", domain: "b.test", port: 1 };
    expect(await outcome(operator().addDomain(input))).toBe(
      'BAD_REQUEST: This stack has no service named "ghost". Available: web, db',
    );
    expect(await db.$count(composeDomains)).toBe(1);
  });

  it("are removed", async () => {
    expect(await operator().removeDomain({ domainId })).toEqual({ success: true });
    expect(await db.$count(composeDomains)).toBe(0);
    expect(await audit()).toMatchObject([
      {
        action: "compose.remove_domain",
        resourceId: stackId,
        resourceName: null,
        metadata: { domain: "shop.test" },
      },
    ]);
  });
});

describe("lifecycle", () => {
  it.each([
    ["stop", "stopped"],
    ["start", "running"],
    ["restart", "running"],
  ] as const)("%s leaves it %s", async (action, status) => {
    await onRemoteServer();
    expect(await operator()[action]({ id: stackId })).toEqual({ success: true });
    expect(h.calls).toEqual([["remote", action, { stackId, stackName: "shop" }]]);
    expect((await row()).status).toBe(status);
    expect(await audit()).toMatchObject([{ action: `compose.${action}`, resourceName: "shop" }]);
  });

  it("keeps the status when Compose fails", async () => {
    h.answers.stop = () => {
      throw new Error("no such project");
    };
    expect(await outcome(operator().stop({ id: stackId }))).toBe(
      "INTERNAL_SERVER_ERROR: no such project",
    );
    expect((await row()).status).toBe("idle");
    expect(await audit()).toEqual([]);
  });
});

describe("delete", () => {
  it("removes the containers, the volumes, the directory and the row", async () => {
    expect(await as("viewerAsAdmin").delete({ id: stackId })).toEqual({ success: true });
    expect(h.calls).toEqual([
      ["local", "down", { stackId, stackName: "shop", removeVolumes: true }],
      ["local", "removeStack", stackId],
    ]);
    expect(await row()).toBeUndefined();
    expect(await db.$count(composeDomains)).toBe(0);
    expect(await audit()).toMatchObject([{ action: "compose.delete", resourceName: "shop" }]);
  });

  it("goes on if there was nothing to remove", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    h.answers.down = () => {
      throw new Error("never deployed");
    };
    expect(await outcome(as("viewerAsAdmin").delete({ id: stackId }))).toBe("ok");
    expect(await row()).toBeUndefined();
    warn.mockRestore();
  });
});
