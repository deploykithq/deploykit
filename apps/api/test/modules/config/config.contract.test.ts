import { asc } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";

import { applications, auditLogs, projectMembers, projects, users } from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `config.*` promises its clients, checked through the real appRouter on
 * a real database. Written against the router as it was before the module
 * existed. What goes into the documents has tests of its own.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  return { db: undefined as any };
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

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;
let encryption: typeof import("../../../src/shared/infrastructure/security/encryption");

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

const as = (who: Person | "anonymous", apiToken: unknown = null) =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: apiToken as any,
  }).config;
const outcome = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (err) => `${err.code}: ${err.message}`,
  );
const audit = () => db.select().from(auditLogs).orderBy(asc(auditLogs.createdAt));

beforeEach(async () => {
  await db.delete(projects);
  await db.delete(auditLogs);
  for (const name of ["foreign", "mine"]) {
    const [project] = await db.insert(projects).values({ name }).returning();
    projectId = project!.id;
    await db.insert(applications).values({
      projectId,
      name: `${name}-api`,
      sourceType: "git",
      repositoryUrl: "https://example.com/x.git",
      envVars: encryption.encryptEnvVars({ API_TOKEN: "s3cret", MODE: "prod" }),
    } as any);
  }
  for (const [name, [, role]] of Object.entries(PEOPLE)) {
    if (role) {
      await db
        .insert(projectMembers)
        .values({ projectId, userId: people[name as Person].id, role });
    }
  }
});

describe("exporting the instance", () => {
  it("is for admins, and never for a read token", async () => {
    const reader = as("admin", { id: MISSING, name: "t", scope: "read" });
    expect(await outcome(as("anonymous").exportInstance({}))).toMatch(/^UNAUTHORIZED/);
    for (const caller of [as("outsider"), as("operator"), reader]) {
      expect(await outcome(caller.exportInstance({}))).toMatch(/^FORBIDDEN/);
    }
    expect(await audit()).toEqual([]);
  });

  it("withholds the secrets unless asked for them", async () => {
    const plain = await as("admin").exportInstance({});
    expect(plain.secrets).toBeNull();
    expect(JSON.stringify(plain)).not.toContain("s3cret");
    expect(plain.counts).toMatchObject({ projects: 2, applications: 2 });
    expect(
      parse(plain.manifest)
        .projects.map((p: any) => p.name)
        .sort(),
    ).toEqual(["foreign", "mine"]);
    const full = await as("admin").exportInstance({ includeSecrets: true });
    expect(full.manifest).not.toContain("s3cret");
    expect(full.secrets).toContain("s3cret");
    expect((await audit()).map((a) => [a.action, a.metadata])).toEqual([
      ["config.export", { scope: "instance", includeSecrets: false, ...plain.counts }],
      ["config.export", { scope: "instance", includeSecrets: true, ...full.counts }],
    ]);
  });
});

describe("exporting a project", () => {
  it("takes an operator of it", async () => {
    const run = (who: Person | "anonymous", id = projectId) =>
      outcome(as(who).exportProject({ projectId: id }));
    expect(await run("anonymous")).toMatch(/^UNAUTHORIZED/);
    expect(await run("outsider")).toBe("NOT_FOUND: Project not found");
    expect(await run("viewer")).toBe("FORBIDDEN: Operator access required for this project");
    expect(await audit()).toEqual([]);
    expect(await run("operator")).toBe("ok");
    expect(await run("operator", MISSING)).toBe("NOT_FOUND: Project not found");
  });

  it("has nothing of the others", async () => {
    const result = await as("operator").exportProject({ projectId, includeSecrets: true });
    expect(JSON.stringify(result)).not.toContain("foreign");
    expect(result.secrets).toContain("s3cret");
    expect((await audit())[0]).toMatchObject({
      action: "config.export",
      resourceType: "project",
      resourceId: projectId,
      metadata: { scope: "project", includeSecrets: true, projects: 1, applications: 1 },
    });
  });
});

describe("importing", () => {
  const exported = async () => {
    const { manifest, secrets } = await as("admin").exportInstance({ includeSecrets: true });
    await db.delete(projects);
    await db.delete(auditLogs);
    return { manifest, secrets: secrets! };
  };

  it("is for admins", async () => {
    const { manifest } = await exported();
    expect(await outcome(as("anonymous").import({ manifest }))).toMatch(/^UNAUTHORIZED/);
    expect(await outcome(as("operator").import({ manifest }))).toMatch(/^FORBIDDEN/);
  });

  it("only plans until told otherwise, and then does just that", async () => {
    const documents = await exported();
    const plan = await as("admin").import(documents);
    expect(plan.applied).toBe(false);
    expect(plan.counts).toMatchObject({ create: expect.any(Number), error: 0 });
    expect(await db.select().from(projects)).toEqual([]);
    expect(await audit()).toEqual([]);

    const done = await as("admin").import({ ...documents, dryRun: false });
    expect(done.applied).toBe(true);
    expect(done.counts).toEqual(plan.counts);
    const apps = await db.select().from(applications).orderBy(asc(applications.name));
    expect(apps.map((a) => a.name)).toEqual(["foreign-api", "mine-api"]);
    expect(encryption.decryptEnvVars(apps[0]!.envVars!)).toEqual({
      API_TOKEN: "s3cret",
      MODE: "prod",
    });
    expect((await audit())[0]).toMatchObject({
      action: "config.import",
      metadata: {
        created: done.counts.create,
        skipped: 0,
        secretsProvided: true,
        missingSecrets: 0,
        warnings: done.warnings.length,
      },
    });
  });

  it("says what is wrong with a document", async () => {
    const { secrets } = await exported();
    for (const manifest of ["{", "a: 1", secrets]) {
      expect(await outcome(as("admin").import({ manifest }))).toMatch(/^BAD_REQUEST: /);
    }
    expect(await db.select().from(projects)).toEqual([]);
  });
});
