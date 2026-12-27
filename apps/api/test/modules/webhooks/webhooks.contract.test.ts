import { createHmac } from "crypto";
import { asc, eq } from "drizzle-orm";
import Fastify from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applications,
  deployments,
  domains,
  githubApps,
  githubInstallations,
  projects,
} from "../../../src/db/schema/index";

import type { FastifyInstance } from "fastify";
import type { DB } from "../../../src/db/index";

/**
 * What `/api/webhooks/*` does with a delivery, through real HTTP requests on a
 * real database. Written against the routes as they were before the module
 * existed; only the path they are imported from has changed since.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  process.env.WEBHOOK_SECRET = "instance-secret";
  return { db: undefined as any, calls: [] as unknown[][], containerGone: false };
});

vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/shared/infrastructure/redis/redis", () => ({
  redis: { del: async (key: string) => h.calls.push(["forget", key]) },
}));
vi.mock("../../../src/shared/infrastructure/queue/job-queue", () => ({
  createQueue: (name: string) =>
    ({ deploy: { add: async (...args: unknown[]) => h.calls.push(["queue", ...args]) } })[name] ?? {},
}));
vi.mock("../../../src/shared/infrastructure/docker/docker-for-server", () => ({
  getDockerForServer: async (serverId: string | null) => ({
    docker: {
      stopAndRemove: async (id: string) => {
        h.calls.push(["remove", serverId, id]);
        if (h.containerGone) throw new Error("no such container");
      },
    },
  }),
}));
vi.mock("../../../src/modules/applications/infrastructure/runtime/github-status", () => ({
  publishDeployStatus: async (...args: unknown[]) => void h.calls.push(["status", ...args]),
  upsertPreviewComment: async (...args: unknown[]) => void h.calls.push(["comment", ...args]),
}));

let db: DB;
let close: () => Promise<void>;
let server: FastifyInstance;
let encryption: typeof import("../../../src/shared/infrastructure/security/encryption");

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  encryption = await import("../../../src/shared/infrastructure/security/encryption");
  const { registerJsonParser, registerWebhookRoutes } = await import("../../../src/modules/webhooks/webhooks.module");
  server = Fastify();
  registerJsonParser(server);
  registerWebhookRoutes(server);
}, 60_000);
afterAll(async () => {
  await server?.close();
  await close?.();
});

const REPO = "https://github.com/acme/api";
const SHA = "a".repeat(40);
let projectId: string;
let personalId: string;
let orgId: string;
let installationRow: string;

beforeEach(async () => {
  await db.delete(projects);
  await db.delete(githubApps);
  projectId = (await db.insert(projects).values({ name: "p" }).returning())[0]!.id;
  const addApp = async (appId: number, secret: string) =>
    (
      await db
        .insert(githubApps)
        .values({
          appId,
          slug: "s",
          name: "n",
          privateKey: "x",
          webhookSecret: encryption.encrypt(secret),
        })
        .returning()
    )[0]!.id;
  personalId = await addApp(111, "personal-secret");
  orgId = await addApp(222, "org-secret");
  installationRow = (
    await db
      .insert(githubInstallations)
      .values({ githubAppId: orgId, installationId: 9, accountLogin: "acme" })
      .returning()
  )[0]!.id;
  h.calls = [];
  h.containerGone = false;
});

const post = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
  const response = await server.inject({
    method: "POST",
    url: `/api/webhooks/${path}`,
    payload: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json", ...headers },
  });
  return { status: response.statusCode, body: response.json() };
};
const sign = (raw: string, secret: string) =>
  "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
const github = (event: string, body: unknown, secret = "org-secret", headers = {}) => {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  return post("github", raw, {
    "x-github-event": event,
    "x-hub-signature-256": sign(raw, secret),
    ...headers,
  });
};
const addApplication = async (values: object = {}) => {
  const [app] = await db
    .insert(applications)
    .values({ projectId, name: "api", repositoryUrl: REPO, ...values } as any)
    .returning();
  return app!.id;
};
const application = (id: string) =>
  db.query.applications.findFirst({ where: eq(applications.id, id) });
const allDeployments = () => db.select().from(deployments).orderBy(asc(deployments.createdAt));
const connected = () => ({ githubInstallationId: installationRow, githubRepoId: 555 });

const push = (extra = {}) => ({
  ref: "refs/heads/main",
  repository: { id: 555, clone_url: `${REPO}.git`, html_url: REPO },
  head_commit: { id: SHA, message: "fix" },
  ...extra,
});
/** As a GitHub App delivers it. */
const appPush = (extra = {}) => push({ installation: { id: 9 }, ...extra });

it("deploys nothing when the branch was deleted", async () => {
  await addApplication();
  const zeros = "0".repeat(40);
  const nothing = {
    status: 200,
    body: { triggered: false, message: "Branch deleted — nothing to deploy" },
  };
  const deleted = push({ deleted: true, after: zeros, head_commit: null });
  expect(await github("push", deleted)).toEqual(nothing);
  expect(
    await post(
      "gitlab",
      {
        object_kind: "push",
        ref: "refs/heads/main",
        after: zeros,
        checkout_sha: null,
        repository: { git_http_url: REPO },
      },
      { "x-gitlab-token": "instance-secret" },
    ),
  ).toEqual(nothing);
  const generic = push({ after: zeros, head_commit: null });
  expect(await post("generic", generic, { "x-webhook-token": "instance-secret" })).toEqual(nothing);
  expect(await allDeployments()).toEqual([]);
  // A new branch comes from zeros instead, and is deployed.
  await github("push", push({ before: zeros, after: SHA, deleted: false }));
  expect(await allDeployments()).toHaveLength(1);
});

describe("a GitHub signature", () => {
  it.each(["org-secret", "personal-secret", "instance-secret"])(
    "may be made with %s",
    async (s) => {
      expect(await github("ping", {}, s)).toEqual({
        status: 200,
        body: { triggered: false, message: "pong" },
      });
    },
  );

  it("is required, and must be right", async () => {
    await addApplication();
    const denied = { status: 401, body: { error: "Invalid webhook signature" } };
    expect(await github("push", push(), "wrong")).toEqual(denied);
    expect(await post("github", push(), { "x-github-event": "push" })).toEqual(denied);
    expect(await github("push", push(), "org-secret", { "x-hub-signature-256": "nope" })).toEqual(
      denied,
    );
    expect(h.calls).toEqual([]);
    expect(await allDeployments()).toEqual([]);
  });

  it("is checked over the bytes as they came", async () => {
    // Escaped and spaced as JSON.stringify never would.
    const raw = '{ "message": "caf\\u00e9" }';
    expect(JSON.stringify(JSON.parse(raw))).not.toBe(raw);
    expect((await github("ping", raw)).status).toBe(200);
  });

  it("must be of the App the delivery names, or the instance's", async () => {
    const named = { "x-github-hook-installation-target-id": "111" };
    expect((await github("ping", {}, "org-secret", named)).status).toBe(401);
    expect((await github("ping", {}, "personal-secret", named)).status).toBe(200);
    expect((await github("ping", {}, "instance-secret", named)).status).toBe(200);
    const unknown = { "x-github-hook-installation-target-id": "999" };
    expect((await github("ping", {}, "org-secret", unknown)).status).toBe(200);
  });
});

it("refuses a body that is not JSON", async () => {
  expect((await post("generic", "{nope")).status).toBe(400);
});

describe("a GitHub push", () => {
  it("deploys the application of that repository and branch", async () => {
    const id = await addApplication({ repositoryUrl: "https://GitHub.com/Acme/API/" });
    await addApplication({ name: "other-branch", branch: "dev" });
    await addApplication({ name: "other-repo", repositoryUrl: `${REPO}-2` });
    await addApplication({ name: "preview", isPreview: true });
    expect(await github("push", push())).toEqual({
      status: 200,
      body: {
        triggered: true,
        applicationId: id,
        message: 'Triggered 1 deployment(s) for branch "main"',
      },
    });
    const [deployment, ...others] = await allDeployments();
    expect(others).toEqual([]);
    expect(deployment).toMatchObject({
      applicationId: id,
      composeServiceId: null,
      status: "queued",
      commitHash: SHA,
      commitMessage: "fix",
      imageName: null,
      startedAt: null,
    });
    expect((await application(id))!.status).toBe("building");
    expect(h.calls).toEqual([
      [
        "queue",
        "deploy",
        { deploymentId: deployment!.id, applicationId: id },
        { jobId: deployment!.id },
      ],
      ["status", deployment!.id, "pending", { description: "Queued" }],
    ]);
  });

  it("deploys a connected application by its repository's id, not its URL", async () => {
    const id = await addApplication({ ...connected(), repositoryUrl: "https://github.com/old/x" });
    await addApplication({ name: "other-repo", ...connected(), githubRepoId: 1 });
    expect((await github("push", appPush())).body).toMatchObject({
      triggered: true,
      applicationId: id,
    });
    expect(await allDeployments()).toHaveLength(1);
  });

  it("never deploys a connected application twice, through an old webhook too", async () => {
    await addApplication(connected());
    expect((await github("push", push(), "instance-secret")).body).toEqual({
      triggered: false,
      message: "No applications found for https://github.com/acme/api (branch: main)",
    });
    const unknown = push({ installation: { id: 1234 } });
    expect((await github("push", unknown)).body.triggered).toBe(false);
  });

  it("deploys every application that matches, busy or not", async () => {
    await addApplication({ status: "building" });
    await addApplication({ name: "worker", ...connected() });
    expect((await github("push", appPush())).body.message).toBe(
      'Triggered 2 deployment(s) for branch "main"',
    );
    await github("push", appPush());
    expect(await allDeployments()).toHaveLength(4);
  });

  it("copes with what is missing", async () => {
    await addApplication();
    expect((await github("push", push({ ref: undefined }))).body).toEqual({
      triggered: false,
      message: "Missing branch or repo URL",
    });
    await github("push", push({ head_commit: null, repository: { html_url: REPO } }));
    expect(await allDeployments()).toMatchObject([{ commitHash: "unknown", commitMessage: "" }]);
    expect((await github("issues", {})).body).toEqual({
      triggered: false,
      message: "Ignored event: issues",
    });
  });
});

describe("a pull request", () => {
  const pr = (action: string, extra = {}) => ({
    action,
    pull_request: { number: 7, title: "Add x", head: { ref: "feature/x", sha: SHA } },
    repository: { id: 555, clone_url: `${REPO}.git` },
    ...extra,
  });
  const PARENT = {
    name: "My API",
    previewEnabled: true,
    previewDomain: "pr.acme.io",
    port: 8080,
    sourceType: "github",
    sourceToken: "sealed-token",
    webhookSecret: "sealed-hook",
    envVars: "sealed-env",
    rootDirectory: "/srv",
    buildType: "dockerfile",
    dockerfilePath: "./D",
    healthCheckType: "tcp",
    healthCheckPath: "/h",
    healthCheckTimeout: 1,
    healthCheckInterval: 2,
    healthCheckRetries: 3,
    replicas: 4,
    volumes: ["v:/data"],
    commitStatusEnabled: false,
  };
  const preview = () =>
    db.query.applications.findFirst({ where: eq(applications.isPreview, true) });

  it("gets a preview of its own", async () => {
    const parentId = await addApplication(PARENT);
    const bare = (await application(await addApplication({ name: "bare" })))!;
    expect(await github("pull_request", pr("opened"))).toEqual({
      status: 200,
      body: { triggered: true, message: "Preview deploy triggered for PR #7 (feature/x)" },
    });
    const created = (await preview())!;
    // What is not inherited (replicas, volumes, its webhook) is as in any new one.
    expect(created).toEqual({
      ...bare,
      id: created.id,
      name: "my-api-pr7",
      status: "building",
      sourceType: "github",
      repositoryUrl: REPO,
      branch: "feature/x",
      sourceToken: "sealed-token",
      commitStatusEnabled: false,
      rootDirectory: "/srv",
      buildType: "dockerfile",
      dockerfilePath: "./D",
      envVars: "sealed-env",
      port: 8080,
      healthCheckType: "tcp",
      healthCheckPath: "/h",
      healthCheckTimeout: 1,
      healthCheckInterval: 2,
      healthCheckRetries: 3,
      isPreview: true,
      parentApplicationId: parentId,
      previewPrNumber: 7,
      previewBranch: "feature/x",
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
    expect(await db.select().from(domains)).toEqual([
      {
        id: expect.any(String),
        applicationId: created.id,
        domain: "pr-7.pr.acme.io",
        port: 8080,
        https: false,
        certificateResolver: "letsencrypt",
        createdAt: expect.any(Date),
      },
    ]);
    const [deployment, ...others] = await allDeployments();
    expect(others).toEqual([]);
    expect(deployment).toMatchObject({
      applicationId: created.id,
      status: "queued",
      commitHash: SHA,
      commitMessage: "PR #7: Add x",
    });
    expect(h.calls).toEqual([
      [
        "queue",
        "deploy",
        { deploymentId: deployment!.id, applicationId: created.id },
        { jobId: deployment!.id },
      ],
      ["status", deployment!.id, "pending", { description: "Building preview" }],
      ["comment", created.id, "deploying", SHA],
    ]);
    expect((await application(parentId))!.status).toBe("idle");
  });

  it("of a connected application copies no credential", async () => {
    await addApplication({ ...PARENT, ...connected(), previewDomain: null, port: null });
    await github("pull_request", pr("opened", { installation: { id: 9 } }));
    expect(await preview()).toMatchObject({ ...connected(), sourceToken: null });
    expect(await db.select().from(domains)).toEqual([]);
  });

  it("deploys the same preview again when it changes", async () => {
    await addApplication(PARENT);
    await github("pull_request", pr("opened"));
    const first = (await preview())!;
    const head = { ref: "renamed", sha: "b".repeat(40) };
    await github(
      "pull_request",
      pr("synchronize", { pull_request: { number: 7, title: "Add x", head } }),
    );
    expect(await db.select().from(applications)).toHaveLength(2);
    expect(await preview()).toMatchObject({
      id: first.id,
      branch: "renamed",
      previewBranch: "renamed",
    });
    expect((await allDeployments()).map((d) => d.commitHash)).toEqual([SHA, head.sha]);
    await github("pull_request", pr("reopened", { pull_request: { number: 8, head } }));
    expect(await db.select().from(applications)).toHaveLength(3);
  });

  it.each([false, true])("removes it when closed (container gone: %s)", async (gone) => {
    await addApplication(PARENT);
    await github("pull_request", pr("opened"));
    const { id } = (await preview())!;
    await db.update(applications).set({ containerId: "c1" }).where(eq(applications.id, id));
    h.calls = [];
    h.containerGone = gone;
    expect((await github("pull_request", pr("closed"))).body).toEqual({
      triggered: false,
      message: "Cleaned up previews for PR #7",
    });
    expect(await application(id)).toBeUndefined();
    expect(h.calls).toEqual([
      ["comment", id, "removed"],
      ["remove", null, "c1"],
    ]);
    h.calls = [];
    expect((await github("pull_request", pr("closed"))).body.triggered).toBe(false);
    expect(h.calls).toEqual([]);
  });

  it("is ignored without previews, for other actions, or incomplete", async () => {
    await addApplication();
    const says = async (body: unknown) => (await github("pull_request", body)).body;
    expect(await says(pr("opened"))).toEqual({
      triggered: false,
      message: "No apps with previews enabled for this repo",
    });
    expect(await says(pr("labeled"))).toEqual({
      triggered: false,
      message: "Ignored PR action: labeled",
    });
    expect(await says(pr("opened", { pull_request: {} }))).toEqual({
      triggered: false,
      message: "Missing PR metadata",
    });
  });
});

describe("a change of the App's installations", () => {
  const event = (action: string, id = 50) => ({
    action,
    installation: {
      id,
      account: { login: "team", type: "Organization", id: 5 },
      repository_selection: "all",
      suspended_at: action === "suspend" ? "2026-01-01T00:00:00Z" : null,
    },
  });
  const rows = () =>
    db.select().from(githubInstallations).orderBy(asc(githubInstallations.installationId));

  it("is filed under the App that signed it", async () => {
    expect((await github("installation", event("created"), "personal-secret")).body).toEqual({
      triggered: false,
      message: "Installation 50 created",
    });
    expect((await rows())[1]).toMatchObject({
      githubAppId: personalId,
      installationId: 50,
      accountLogin: "team",
      accountType: "Organization",
      accountId: 5,
      repositorySelection: "all",
      suspendedAt: null,
    });
    expect(h.calls).toEqual([["forget", "gh:repos:50"]]);
    await github("installation", event("suspend"), "personal-secret");
    expect(await rows()).toHaveLength(2);
    expect((await rows())[1]!.suspendedAt).toEqual(new Date("2026-01-01T00:00:00Z"));
  });

  it("deletes one, and leaves its applications", async () => {
    const id = await addApplication(connected());
    expect((await github("installation", event("deleted", 9))).body.message).toBe(
      "Installation 9 removed",
    );
    expect(await rows()).toEqual([]);
    expect((await application(id))!.githubInstallationId).toBeNull();
    expect(h.calls).toEqual([["forget", "gh:repos:9"]]);
  });

  it("of repositories only forgets the cached list", async () => {
    const { body } = await github("installation_repositories", event("added", 9));
    expect(body).toEqual({ triggered: false, message: "Installation 9 repositories added" });
    expect(h.calls).toEqual([["forget", "gh:repos:9"]]);
  });

  it("takes the App's own secret", async () => {
    const { body } = await github("installation", event("deleted", 9), "instance-secret");
    expect(body).toEqual({
      triggered: false,
      message: "Installation event not signed by a GitHub App — ignored",
    });
    expect(await rows()).toHaveLength(1);
    expect((await github("installation", { action: "created" })).body.message).toBe(
      "Missing installation id",
    );
  });
});

describe("GitLab", () => {
  const URL = "https://gitlab.com/acme/api";
  const gitlab = (body: unknown, token = "instance-secret") =>
    post("gitlab", body, { "x-gitlab-token": token });
  const push = {
    object_kind: "push",
    ref: "refs/heads/main",
    checkout_sha: SHA,
    commits: [{ message: "first" }, { message: "second" }],
    repository: { git_http_url: `${URL}.git` },
  };
  const mr = (action: string) => ({
    object_kind: "merge_request",
    object_attributes: {
      action,
      iid: 3,
      title: "T",
      source_branch: "f",
      last_commit: { id: SHA },
    },
    repository: { url: URL },
  });

  it("takes the instance's token", async () => {
    const denied = { status: 401, body: { error: "Invalid webhook token" } };
    expect(await gitlab(push, "org-secret")).toEqual(denied);
    expect(await post("gitlab", push)).toEqual(denied);
  });

  it("deploys on push", async () => {
    const id = await addApplication({ repositoryUrl: URL });
    expect((await gitlab(push)).body).toMatchObject({ triggered: true, applicationId: id });
    expect(await allDeployments()).toMatchObject([{ commitHash: SHA, commitMessage: "first" }]);
    expect((await gitlab({ ...push, ref: undefined })).body.message).toBe(
      "Missing branch or repo URL",
    );
    expect((await gitlab({ object_kind: "note" })).body.message).toBe("Ignored event: note");
  });

  it("previews merge requests", async () => {
    await addApplication({ repositoryUrl: URL, previewEnabled: true });
    expect((await gitlab(mr("open"))).body).toEqual({
      triggered: true,
      message: "Preview deploy triggered for MR !3 (f)",
    });
    expect((await allDeployments())[0]!.commitMessage).toBe("MR !3: T");
    await gitlab(mr("update"));
    expect(await db.select().from(applications)).toHaveLength(2);
    expect((await gitlab(mr("approved"))).body.message).toBe("Ignored MR action: approved");
    expect((await gitlab(mr("merge"))).body).toEqual({
      triggered: false,
      message: "Cleaned up previews for MR !3",
    });
    expect(await db.select().from(applications)).toHaveLength(1);
    expect((await gitlab({ ...mr("open"), repository: {} })).body.message).toBe(
      "Missing MR metadata",
    );
  });
});

describe("any other sender", () => {
  const generic = (token?: string, extra = {}) =>
    post("generic", push(extra), token ? { "x-webhook-token": token } : {});
  const DENIED = { status: 401, body: { error: "Invalid or missing webhook token" } };

  it("takes the instance's token, without telling what exists", async () => {
    await addApplication();
    expect(await generic()).toEqual(DENIED);
    expect(await generic("wrong")).toEqual(DENIED);
    expect(await generic("wrong", { ref: "refs/heads/none" })).toEqual(DENIED);
    expect(await allDeployments()).toEqual([]);
    expect((await generic("instance-secret")).body.triggered).toBe(true);
    expect(await generic("instance-secret", { ref: "refs/heads/none" })).toEqual({
      status: 200,
      body: {
        triggered: false,
        message: "No applications found for https://github.com/acme/api (branch: none)",
      },
    });
  });

  it("takes an application's own secret instead, if it has one", async () => {
    const id = await addApplication({ webhookSecret: encryption.encrypt("own") });
    await addApplication({ name: "b", webhookSecret: encryption.encrypt("other") });
    await addApplication({ name: "c" });
    await addApplication({ name: "broken", webhookSecret: "not sealed" });
    expect((await generic("own")).body).toMatchObject({ triggered: true, applicationId: id });
    expect(await allDeployments()).toHaveLength(1);
    // The instance's token does not open those.
    expect((await generic("instance-secret")).body.message).toMatch(/^Triggered 1 /);
  });

  it("deploys connected applications by URL", async () => {
    await addApplication(connected());
    expect((await generic("instance-secret")).body.triggered).toBe(true);
  });

  it("understands other payloads", async () => {
    await addApplication();
    await generic("instance-secret", {
      repository: { links: { html: { href: REPO } } },
      head_commit: undefined,
      after: SHA,
      commits: [{ message: "m" }],
    });
    expect(await allDeployments()).toMatchObject([{ commitHash: SHA, commitMessage: "m" }]);
    expect(await generic("instance-secret", { repository: {} })).toEqual({
      status: 200,
      body: { triggered: false, message: "Could not extract branch/repo from payload" },
    });
  });
});
