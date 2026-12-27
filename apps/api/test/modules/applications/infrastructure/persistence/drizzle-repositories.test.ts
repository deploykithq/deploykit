import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { applications, deployments, domains, projects } from "../../../../../src/db/schema/index";
import { createTestDb } from "../../../../support/test-db";
import { Application } from "../../../../../src/modules/applications/domain/application.entity";
import { Deployment } from "../../../../../src/modules/applications/domain/deployment.entity";
import { createDomain } from "../../../../../src/modules/applications/domain/domain";
import { DrizzleApplicationRepository } from "../../../../../src/modules/applications/infrastructure/persistence/drizzle-application.repository";
import { DrizzleDeploymentRepository } from "../../../../../src/modules/applications/infrastructure/persistence/drizzle-deployment.repository";
import { DrizzleDomainRepository } from "../../../../../src/modules/applications/infrastructure/persistence/drizzle-domain.repository";

import type { DB } from "../../../../../src/db/index";

let db: DB;
let close: () => Promise<void>;
let application: Application;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
}, 60_000);
afterAll(() => close?.());

beforeEach(async () => {
  const [project] = await db.insert(projects).values({ name: "p" }).returning();
  application = Application.create({ projectId: project!.id, name: "a", sourceType: "github" });
  await new DrizzleApplicationRepository(db).save(application);
});

describe("DrizzleApplicationRepository", () => {
  it("gives back what it saved", async () => {
    const found = await new DrizzleApplicationRepository(db).findById(application.id);
    expect(found!.toState()).toEqual(application.toState());
  });

  it("starts from the same defaults as the database", async () => {
    const { projectId, name } = application.toState();
    const [row] = await db.insert(applications).values({ projectId, name }).returning();
    const { id: _i, createdAt: _c, updatedAt: _u, ...defaults } = row!;
    expect(application.toState()).toMatchObject(defaults);
  });

  it("does not undo what a worker wrote meanwhile", async () => {
    const repository = new DrizzleApplicationRepository(db);
    const editing = (await repository.findById(application.id))!;
    await db
      .update(applications)
      .set({ status: "running", containerId: "c", replicas: 4 })
      .where(eq(applications.id, application.id));
    editing.updateSettings({ name: "renamed" });
    await repository.save(editing);
    expect((await repository.findById(application.id))!.toState()).toMatchObject({
      name: "renamed",
      status: "running",
      containerId: "c",
      replicas: 4,
    });
  });

  it("does not bring back an application deleted while it was being edited", async () => {
    const repository = new DrizzleApplicationRepository(db);
    const editing = (await repository.findById(application.id))!;
    await repository.delete(application.id);
    editing.updateSettings({ name: "back" });
    await expect(repository.save(editing)).rejects.toThrow("does not exist");
    expect(await repository.findById(application.id)).toBeNull();
  });
});

describe("DrizzleDeploymentRepository", () => {
  it("gives back what it saved, and leaves the worker's logs alone", async () => {
    const repository = new DrizzleDeploymentRepository(db);
    const deployment = Deployment.queue(application.id, "dev");
    await repository.save(deployment);
    expect((await repository.findById(deployment.id))!.toState()).toEqual(deployment.toState());

    await db.update(deployments).set({ buildLogs: "log" }).where(eq(deployments.id, deployment.id));
    deployment.fail("boom");
    await repository.save(deployment);
    expect((await repository.findById(deployment.id))!.toState()).toMatchObject({
      status: "failed",
      errorMessage: "boom",
      buildLogs: "log",
    });
  });

  it("starts from the same defaults as the database", async () => {
    const [row] = await db
      .insert(deployments)
      .values({ applicationId: application.id })
      .returning();
    const { id: _i, createdAt: _c, ...defaults } = row!;
    expect(Deployment.queue(application.id).toState()).toMatchObject(defaults);
  });
});

describe("DrizzleDomainRepository", () => {
  it("gives back what it added", async () => {
    const repository = new DrizzleDomainRepository(db);
    const domain = createDomain({
      applicationId: application.id,
      domain: "a.example.com",
      port: 80,
      https: false,
    });
    await repository.add(domain);
    expect(await repository.listByApplication(application.id)).toEqual([domain]);
    await repository.delete(domain.id);
    expect(await repository.findById(domain.id)).toBeNull();
    expect(await db.$count(domains)).toBe(0);
  });
});
