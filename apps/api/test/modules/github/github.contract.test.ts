import { generateKeyPairSync } from "crypto";
import jwt from "jsonwebtoken";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applications,
  auditLogs,
  githubApps,
  githubInstallations,
  projectMembers,
  projects,
  users,
} from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `github.*` promises its clients, checked through the real appRouter on
 * a real database, against a fake api.github.com. Written against the router
 * as it was before the module existed, so it knows nothing of its layers.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  return { db: undefined as any, redis: new Map<string, string>() };
});

vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/shared/infrastructure/redis/redis", () => ({
  redis: {
    get: async (key: string) => h.redis.get(key) ?? null,
    set: async (key: string, value: string) => void h.redis.set(key, value),
    del: async (key: string) => void h.redis.delete(key),
    getdel: async (key: string) => {
      const value = h.redis.get(key) ?? null;
      h.redis.delete(key);
      return value;
    },
  },
  isRateLimited: vi.fn(async () => false),
}));
vi.mock("../../../src/shared/infrastructure/queue/job-queue", () => ({
  createQueue: () => ({}),
}));

const newKey = () =>
  generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
  });
const KEYS = { 111: newKey(), 222: newKey(), 333: newKey() };

interface Call {
  method: string;
  url: string;
  /** The App that signed it, or the installation token it carries. */
  by: string;
}
let calls: Call[];
/** What api.github.com answers, by "METHOD path". A function sees who asks. */
let answers: Record<string, [number, unknown] | ((by: string) => [number, unknown])>;

const whoSigned = (authorization = ""): string => {
  const [scheme, value] = authorization.split(" ");
  if (scheme !== "Bearer") return value ?? "nobody";
  const { iss } = jwt.decode(value!) as { iss: string };
  const key = KEYS[Number(iss) as keyof typeof KEYS].publicKey;
  jwt.verify(value!, key, { algorithms: ["RS256"] });
  return `app ${iss}`;
};

vi.stubGlobal("fetch", async (url: string, init: any) => {
  const { host, pathname } = new URL(url);
  const by = whoSigned(init.headers.Authorization);
  calls.push({ method: init.method, url, by });
  const answer = answers[`${init.method} ${host === "api.github.com" ? "" : host}${pathname}`];
  const [status, body] = (typeof answer === "function" ? answer(by) : answer) ?? [
    404,
    { message: "Not Found" },
  ];
  return new Response(JSON.stringify(body), { status });
});

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;
let encryption: typeof import("../../../src/shared/infrastructure/security/encryption");
let forgetApps: () => void;

const MISSING = "00000000-0000-4000-8000-000000000000";
const PEOPLE = {
  outsider: ["operator", null],
  viewer: ["operator", "viewer"],
  operator: ["viewer", "operator"],
  admin: ["admin", null],
} as const;
type Person = keyof typeof PEOPLE;
const people = {} as Record<Person, UserT>;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  ({ appRouter } = await import("../../../src/routers/index"));
  encryption = await import("../../../src/shared/infrastructure/security/encryption");
  ({ invalidateGitHubApp: forgetApps } =
    await import("../../../src/modules/github/infrastructure/runtime/github-app"));
  for (const [name, [role]] of Object.entries(PEOPLE)) {
    const [user] = await db
      .insert(users)
      .values({ email: `${name}@example.com`, password: "x", role })
      .returning();
    people[name as Person] = user!;
  }
}, 60_000);
afterAll(() => close?.());

let projectId: string;
let foreignProjectId: string;
/** Two Apps: one on a personal account, one on an organization. */
let personalId: string;
let orgId: string;
let personalInstallation: string;
let orgInstallation: string;

const as = (who: Person | "anonymous", apiToken: unknown = null) =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: apiToken as any,
  }).github;
type Caller = ReturnType<typeof as>;
const admin = () => as("admin");

const outcome = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (err) => `${err.code}: ${err.message}`,
  );
const audit = () => db.select().from(auditLogs).orderBy(asc(auditLogs.createdAt));
const lastAudit = async () => (await audit()).at(-1);
const installationRow = (id: string) =>
  db.query.githubInstallations.findFirst({ where: eq(githubInstallations.id, id) });

const IDENTITY = {
  slug: "dk",
  name: "DeployKit",
  owner: { login: "acme" },
  html_url: "https://github.com/apps/dk",
  permissions: { contents: "read" },
  events: ["push"],
};
const remote = (id: number, login = "acme", extra = {}) => ({
  id,
  account: { login, type: "Organization", id: 5 },
  repository_selection: "selected",
  suspended_at: null,
  ...extra,
});
const repo = (id: number, full_name: string) => ({
  id,
  full_name,
  name: full_name.split("/")[1],
  private: true,
  default_branch: "trunk",
  html_url: `https://github.com/${full_name}`,
});
const token = (value: string): [number, unknown] => [
  201,
  { token: value, expires_at: new Date(Date.now() + 3_600_000).toISOString() },
];

beforeEach(async () => {
  await db.delete(projects);
  await db.delete(githubApps);
  await db.delete(auditLogs);
  h.redis.clear();
  forgetApps();
  calls = [];
  process.env.WEB_URL = "https://deploy.acme.io/";

  const addProject = async (name: string) =>
    (await db.insert(projects).values({ name }).returning())[0]!.id;
  projectId = await addProject("mine");
  foreignProjectId = await addProject("foreign");
  for (const [name, [, role]] of Object.entries(PEOPLE)) {
    if (role) {
      await db
        .insert(projectMembers)
        .values({ projectId, userId: people[name as Person].id, role });
    }
  }
  const addApp = async (appId: 111 | 222, ownerLogin: string) => {
    const [app] = await db
      .insert(githubApps)
      .values({
        appId,
        slug: `dk-${ownerLogin}`,
        name: `DK ${ownerLogin}`,
        ownerLogin,
        clientSecret: appId === 111 ? encryption.encrypt("CLIENT") : null,
        privateKey: encryption.encrypt(KEYS[appId].privateKey),
        webhookSecret: encryption.encrypt("HOOK"),
        createdAt: new Date(2026, 0, appId === 111 ? 1 : 2),
      })
      .returning();
    return app!.id;
  };
  personalId = await addApp(111, "me");
  orgId = await addApp(222, "acme");
  const addInstallation = async (githubAppId: string, installationId: number, login: string) => {
    const [row] = await db
      .insert(githubInstallations)
      .values({ githubAppId, installationId, accountLogin: login })
      .returning();
    return row!.id;
  };
  personalInstallation = await addInstallation(personalId, 1, "me");
  orgInstallation = await addInstallation(orgId, 2, "acme");

  answers = {
    "GET /app": [200, IDENTITY],
    "POST /app/installations/1/access_tokens": token("token-1"),
    "POST /app/installations/2/access_tokens": token("token-2"),
    "GET /installation/repositories": [
      200,
      { repositories: [repo(20, "acme/web"), repo(10, "acme/api")] },
    ],
    "GET /repos/acme/web/branches": [200, [{ name: "main" }, { name: "dev" }]],
    "GET /app/installations": [200, [remote(2)]],
    "GET /app/installations/2": (by) =>
      by === "app 222" ? [200, remote(2)] : [404, { message: "Not Found" }],
    "POST /app-manifests/CODE/conversions": [
      201,
      {
        id: 333,
        slug: "new",
        name: "New",
        owner: { login: "other" },
        html_url: "https://github.com/apps/new",
        pem: KEYS[333].privateKey,
        webhook_secret: "NEWHOOK",
        client_id: "cid",
        client_secret: "NEWCLIENT",
      },
    ],
  };
});

const connect = () => ({
  appId: 333,
  privateKey: KEYS[333].privateKey,
  webhookSecret: "NEWHOOK",
});

describe("who may do what", () => {
  const forAdmins: Record<string, (c: Caller) => Promise<unknown>> = {
    startManifest: (c) => c.startManifest({}),
    completeManifest: (c) => c.completeManifest({ code: "CODE", state: "s" }),
    connectExisting: (c) => c.connectExisting(connect()),
    test: (c) => c.test({ appId: orgId }),
    syncInstallation: (c) => c.syncInstallation({ installationId: 2 }),
    syncInstallations: (c) => c.syncInstallations({ appId: orgId }),
    disconnect: (c) => c.disconnect({ appId: orgId }),
  };
  const inProject: Record<string, (c: Caller, projectId: string) => Promise<unknown>> = {
    listInstallations: (c, id) => c.listInstallations({ projectId: id }),
    listRepositories: (c, id) =>
      c.listRepositories({ projectId: id, installationId: orgInstallation }),
    listBranches: (c, id) =>
      c.listBranches({
        projectId: id,
        installationId: orgInstallation,
        repoFullName: "acme/web",
      }),
  };

  it.each(Object.keys(forAdmins))("%s is for admins", async (name) => {
    const call = forAdmins[name]!;
    expect(await outcome(call(as("anonymous")))).toMatch(/^UNAUTHORIZED/);
    for (const who of ["outsider", "viewer", "operator"] as const) {
      expect(await outcome(call(as(who)))).toMatch(/^FORBIDDEN/);
    }
    expect(calls).toEqual([]);
    expect(await audit()).toEqual([]);
    expect(await outcome(call(admin()))).not.toMatch(/^(FORBIDDEN|UNAUTHORIZED)/);
  });

  it.each(Object.keys(inProject))("%s takes an operator of the project", async (name) => {
    const call = inProject[name]!;
    expect(await outcome(call(as("anonymous"), projectId))).toMatch(/^UNAUTHORIZED/);
    expect(await outcome(call(as("outsider"), projectId))).toBe("NOT_FOUND: Project not found");
    expect(await outcome(call(as("operator"), foreignProjectId))).toBe(
      "NOT_FOUND: Project not found",
    );
    expect(await outcome(call(as("viewer"), projectId))).toBe(
      "FORBIDDEN: Operator access is required",
    );
    expect(calls).toEqual([]);
    expect(await outcome(call(as("operator"), projectId))).toBe("ok");
    expect(await outcome(call(admin(), projectId))).toBe("ok");
  });
});

const publicApp = (id: string, appId: number, login: string, hasClientSecret: boolean) => ({
  id,
  appId,
  slug: `dk-${login}`,
  name: `DK ${login}`,
  ownerLogin: login,
  htmlUrl: null,
  apiBaseUrl: "https://api.github.com",
  webBaseUrl: "https://github.com",
  createdAt: expect.any(Date),
  hasClientSecret,
});
const publicInstallation = (id: string, installationId: number, login: string) => ({
  id,
  installationId,
  accountLogin: login,
  accountType: null,
  repositorySelection: null,
  suspended: false,
  settingsUrl: `https://github.com/settings/installations/${installationId}`,
});

describe("status", () => {
  it("tells admins about every App, oldest first", async () => {
    expect(await admin().status()).toEqual({
      configured: true,
      apps: [
        {
          ...publicApp(personalId, 111, "me", true),
          installUrl: "https://github.com/apps/dk-me/installations/new",
          installations: [publicInstallation(personalInstallation, 1, "me")],
        },
        {
          ...publicApp(orgId, 222, "acme", false),
          installUrl: "https://github.com/apps/dk-acme/installations/new",
          installations: [publicInstallation(orgInstallation, 2, "acme")],
        },
      ],
    });
  });

  it("tells everyone else only whether there is one", async () => {
    for (const who of ["outsider", "viewer", "operator"] as const) {
      expect(await as(who).status()).toEqual({ configured: true, apps: [] });
    }
    await db.delete(githubApps);
    forgetApps();
    expect(await as("operator").status()).toEqual({ configured: false, apps: [] });
    expect(await admin().status()).toEqual({ configured: false, apps: [] });
    expect(await outcome(as("anonymous").status())).toMatch(/^UNAUTHORIZED/);
  });
});

describe("registering through a manifest", () => {
  const stateOf = (postUrl: string) => new URL(postUrl).searchParams.get("state")!;

  it("hands the browser what to post", async () => {
    const started = await admin().startManifest({ organization: "acme" });
    expect(started).toMatchObject({
      webhookUrl: "https://deploy.acme.io/api/webhooks/github",
      redirectUrl: "https://deploy.acme.io/settings/github/callback",
    });
    expect(started.postUrl).toMatch(
      /^https:\/\/github\.com\/organizations\/acme\/settings\/apps\/new\?state=/,
    );
    expect(JSON.parse(started.manifest)).toMatchObject({
      name: "DeployKit - deploy.acme.io (acme)",
      public: false,
      hook_attributes: { url: started.webhookUrl, active: true },
    });
    const own = await admin().startManifest({ name: "Mine" });
    expect(own.postUrl).toMatch(/^https:\/\/github\.com\/settings\/apps\/new\?state=/);
    expect(JSON.parse(own.manifest).name).toBe("Mine");
  });

  it("needs a URL GitHub can reach", async () => {
    process.env.WEB_URL = "http://localhost:5173";
    expect(await outcome(admin().startManifest({}))).toMatch(
      /^PRECONDITION_FAILED: GitHub cannot reach http:\/\/localhost:5173/,
    );
    delete process.env.WEB_URL;
    expect(await outcome(admin().startManifest({}))).toMatch(
      /^PRECONDITION_FAILED: WEB_URL is not set/,
    );
  });

  it("stores the App GitHub made, once per link", async () => {
    const state = stateOf((await admin().startManifest({})).postUrl);
    const result = await admin().completeManifest({ code: "CODE", state });
    const row = (await db.query.githubApps.findFirst({ where: eq(githubApps.appId, 333) }))!;
    expect(result).toEqual({
      app: {
        id: row.id,
        appId: 333,
        slug: "new",
        name: "New",
        ownerLogin: "other",
        htmlUrl: "https://github.com/apps/new",
        apiBaseUrl: "https://api.github.com",
        webBaseUrl: "https://github.com",
        createdAt: row.createdAt,
        hasClientSecret: true,
      },
      installUrl: "https://github.com/apps/new/installations/new",
    });
    expect(row.clientId).toBe("cid");
    expect(
      [row.privateKey, row.webhookSecret, row.clientSecret!].map((s) => encryption.decrypt(s)),
    ).toEqual([KEYS[333].privateKey, "NEWHOOK", "NEWCLIENT"]);
    expect(await lastAudit()).toMatchObject({
      action: "github_app.create",
      resourceType: "github_app",
      resourceId: row.id,
      resourceName: "New",
      metadata: { appId: 333, via: "manifest" },
    });
    expect((await admin().status()).apps).toHaveLength(3);

    expect(await outcome(admin().completeManifest({ code: "CODE", state }))).toBe(
      "BAD_REQUEST: This registration link has expired or was already used. Start again from Settings.",
    );
  });

  it("passes on GitHub's refusal", async () => {
    const state = stateOf((await admin().startManifest({})).postUrl);
    expect(await outcome(admin().completeManifest({ code: "OLD", state }))).toBe(
      "NOT_FOUND: GitHub: Not Found",
    );
    expect(await db.select().from(githubApps)).toHaveLength(2);
    expect(await audit()).toEqual([]);
  });
});

describe("connecting an existing App", () => {
  it("proves the key, and takes the App's identity from GitHub", async () => {
    const result = await admin().connectExisting({
      ...connect(),
      privateKey: `\n${KEYS[333].privateKey.replace(/\n/g, "\r\n")}\n`,
      clientId: "cid",
      clientSecret: "SECRET",
    });
    expect(calls).toEqual([{ method: "GET", url: "https://api.github.com/app", by: "app 333" }]);
    const row = (await db.query.githubApps.findFirst({ where: eq(githubApps.appId, 333) }))!;
    expect(result.app).toMatchObject({ id: row.id, slug: "dk", name: "DeployKit" });
    expect(result.app).toMatchObject({ ownerLogin: "acme", hasClientSecret: true });
    expect(result.installUrl).toBe("https://github.com/apps/dk/installations/new");
    expect(encryption.decrypt(row.privateKey)).toBe(KEYS[333].privateKey.trim());
    expect(encryption.decrypt(row.webhookSecret)).toBe("NEWHOOK");
    expect(encryption.decrypt(row.clientSecret!)).toBe("SECRET");
    expect(await lastAudit()).toMatchObject({
      action: "github_app.create",
      metadata: { appId: 333, via: "manual" },
    });
    expect(JSON.stringify([result, await audit(), await admin().status()])).not.toMatch(
      /PRIVATE KEY|NEWHOOK|SECRET"/,
    );
  });

  it("reaches an enterprise server", async () => {
    answers["GET ghe.acme.io/api/v3/app"] = [200, IDENTITY];
    const result = await admin().connectExisting({
      ...connect(),
      apiBaseUrl: "https://ghe.acme.io/api/v3",
      webBaseUrl: "https://ghe.acme.io",
    });
    expect(result.installUrl).toBe("https://ghe.acme.io/apps/dk/installations/new");
    expect(result.app.apiBaseUrl).toBe("https://ghe.acme.io/api/v3");
  });

  it("refuses one already connected, a bad key, and what GitHub refuses", async () => {
    expect(await outcome(admin().connectExisting({ ...connect(), appId: 111 }))).toBe(
      "CONFLICT: That GitHub App is already connected.",
    );
    expect(
      await outcome(admin().connectExisting({ ...connect(), privateKey: "x".repeat(200) })),
    ).toMatch(/^BAD_REQUEST: That does not look like a PEM private key/);
    expect(calls).toEqual([]);
    answers["GET /app"] = [401, { message: "Bad credentials" }];
    expect(await outcome(admin().connectExisting(connect()))).toBe(
      "BAD_REQUEST: GitHub: Bad credentials",
    );
    expect(await db.select().from(githubApps)).toHaveLength(2);
    expect(await audit()).toEqual([]);
  });
});

describe("test", () => {
  it("shows what the App is granted", async () => {
    expect(await admin().test({ appId: orgId })).toEqual({
      ok: true,
      name: "DeployKit",
      permissions: { contents: "read" },
      events: ["push"],
    });
    expect(calls.map((c) => c.by)).toEqual(["app 222"]);
    answers["GET /app"] = [401, { message: "Bad credentials" }];
    expect(await outcome(admin().test({ appId: orgId }))).toBe(
      "BAD_REQUEST: GitHub: Bad credentials",
    );
    expect(await outcome(admin().test({ appId: MISSING }))).toBe("NOT_FOUND: GitHub App not found");
  });
});

describe("installations", () => {
  it("records one under the App that owns it", async () => {
    answers["GET /app/installations/9"] = (by) =>
      by === "app 222"
        ? [200, remote(9, "team", { suspended_at: "2026-01-01T00:00:00Z" })]
        : [404, {}];
    const result = await admin().syncInstallation({ installationId: 9 });
    expect(calls.map((c) => c.by)).toEqual(["app 111", "app 222"]);
    expect(result).toEqual({
      ...publicInstallation(result.id, 9, "team"),
      accountType: "Organization",
      repositorySelection: "selected",
      suspended: true,
    });
    expect(await installationRow(result.id)).toMatchObject({
      githubAppId: orgId,
      accountId: 5,
      suspendedAt: new Date("2026-01-01T00:00:00Z"),
    });
    // Again: the same row, brought up to date.
    answers["GET /app/installations/9"] = (by) =>
      by === "app 222" ? [200, remote(9, "renamed")] : [404, {}];
    expect(await admin().syncInstallation({ installationId: 9 })).toMatchObject({
      id: result.id,
      accountLogin: "renamed",
      suspended: false,
    });
  });

  it("explains why it cannot", async () => {
    const sync = (installationId: number) => outcome(admin().syncInstallation({ installationId }));
    expect(await sync(77)).toBe("NOT_FOUND: GitHub: Not Found");
    // Not "someone else's": the next App is not asked.
    calls = [];
    answers["GET /app/installations/2"] = [401, { message: "Bad credentials" }];
    expect(await sync(2)).toBe("BAD_REQUEST: GitHub: Bad credentials");
    expect(calls).toHaveLength(1);
    await db.delete(githubApps);
    forgetApps();
    expect(await sync(2)).toBe(
      "PRECONDITION_FAILED: No GitHub App is configured. Register one in Settings first.",
    );
  });

  it("syncs all of one App's, and forgets those that are gone", async () => {
    answers["GET /app/installations"] = [200, [remote(8, "new"), remote(2, "acme-renamed")]];
    await db
      .insert(githubInstallations)
      .values({ githubAppId: orgId, installationId: 7, accountLogin: "gone" });
    expect(await admin().syncInstallations({ appId: orgId })).toEqual({ found: 2, removed: 1 });
    const rows = await db
      .select()
      .from(githubInstallations)
      .orderBy(asc(githubInstallations.installationId));
    expect(rows.map((r) => [r.installationId, r.accountLogin])).toEqual([
      [1, "me"],
      [2, "acme-renamed"],
      [8, "new"],
    ]);
    expect(rows[1]!.id).toBe(orgInstallation);
    expect(await lastAudit()).toMatchObject({
      action: "github_app.sync",
      resourceId: orgId,
      resourceName: "DK acme",
      metadata: { found: 2, removed: 1 },
    });
    answers["GET /app/installations"] = [500, {}];
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const failed = outcome(admin().syncInstallations({ appId: orgId }));
    for (let i = 0; i < 40; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      await vi.advanceTimersByTimeAsync(1000);
    }
    vi.useRealTimers();
    expect(await failed).toMatch(/^BAD_REQUEST: GitHub: /);
    expect(await db.select().from(githubInstallations)).toHaveLength(3);
    expect(await outcome(admin().syncInstallations({ appId: MISSING }))).toBe(
      "NOT_FOUND: GitHub App not found",
    );
  });
});

describe("disconnect", () => {
  const link = (name: string, githubInstallationId: string) =>
    db.insert(applications).values({ projectId, name, githubInstallationId } as any);

  it("asks first if applications deploy through it", async () => {
    await link("a", orgInstallation);
    await link("b", orgInstallation);
    await link("other", personalInstallation);
    expect(await outcome(admin().disconnect({ appId: orgId }))).toBe(
      "CONFLICT: 2 application(s) deploy through this App. Disconnecting leaves them " +
        "without credentials until you set an access token or reconnect. Confirm to continue.",
    );
    expect(await admin().disconnect({ appId: orgId, confirm: true })).toEqual({
      affectedApplications: 2,
    });
    const left = await db.select().from(applications).orderBy(asc(applications.name));
    expect(left.map((a) => a.githubInstallationId)).toEqual([null, null, personalInstallation]);
    expect(await lastAudit()).toMatchObject({
      action: "github_app.delete",
      resourceType: "github_app",
      resourceId: orgId,
      resourceName: "DK acme",
      metadata: { affectedApplications: 2 },
    });
    expect((await admin().status()).apps.map((a) => a.id)).toEqual([personalId]);
  });

  it("needs no confirmation otherwise", async () => {
    await link("other", personalInstallation);
    expect(await admin().disconnect({ appId: orgId })).toEqual({ affectedApplications: 0 });
    expect(await outcome(admin().disconnect({ appId: orgId }))).toBe(
      "NOT_FOUND: GitHub App not found",
    );
  });
});

describe("picking a repository", () => {
  it("offers the installations of every App", async () => {
    expect(await as("operator").listInstallations({ projectId })).toEqual([
      publicInstallation(orgInstallation, 2, "acme"),
      publicInstallation(personalInstallation, 1, "me"),
    ]);
  });

  it("lists repositories by name with the installation's own token", async () => {
    const list = () =>
      as("operator").listRepositories({ projectId, installationId: orgInstallation });
    const expected = {
      repos: [
        {
          id: 10,
          fullName: "acme/api",
          name: "api",
          private: true,
          defaultBranch: "trunk",
          htmlUrl: "https://github.com/acme/api",
        },
        expect.objectContaining({ id: 20, fullName: "acme/web" }),
      ],
      truncated: false,
    };
    expect(await list()).toEqual(expected);
    expect(calls.map((c) => c.by)).toEqual(["app 222", "token-2"]);
    // Cached.
    expect(await list()).toEqual(expected);
    expect(calls).toHaveLength(2);
  });

  it("lists branches", async () => {
    const branches = (repoFullName: string) =>
      as("operator").listBranches({ projectId, installationId: orgInstallation, repoFullName });
    expect(await branches("acme/web")).toEqual(["main", "dev"]);
    expect(await outcome(branches("acme/none"))).toBe("NOT_FOUND: GitHub: Not Found");
    calls = [];
    expect(await outcome(branches("../app/x"))).toMatch(/^BAD_REQUEST/);
    expect(calls).toEqual([]);
  });

  it("explains why it cannot", async () => {
    const list = (installationId: string) =>
      outcome(as("operator").listRepositories({ projectId, installationId }));
    expect(await list(MISSING)).toBe("NOT_FOUND: GitHub App installation not found");
    await db.update(githubInstallations).set({ suspendedAt: new Date() });
    expect(await list(orgInstallation)).toBe(
      'BAD_REQUEST: The GitHub App installation for "acme" is suspended.',
    );
  });
});
