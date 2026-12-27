import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { projectMembers, projects, users } from "../../../../../src/db/schema/index";
import { createTestDb } from "../../../../support/test-db";
import { ProjectMember } from "../../../../../src/modules/projects/domain/project-member.entity";
import { Project } from "../../../../../src/modules/projects/domain/project.entity";
import { DrizzleProjectMemberRepository } from "../../../../../src/modules/projects/infrastructure/persistence/drizzle-project-member.repository";
import { DrizzleProjectRepository } from "../../../../../src/modules/projects/infrastructure/persistence/drizzle-project.repository";

import type { DB } from "../../../../../src/db/index";

vi.mock("../../../../../src/db/index", () => ({ db: {} }));

let db: DB;
let close: () => Promise<void>;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
}, 60_000);
afterAll(() => close?.());

describe("DrizzleProjectRepository", () => {
  it("gives back what it saved", async () => {
    const repository = new DrizzleProjectRepository(db);
    const project = Project.create("Shop", "d");
    project.configureStatusPage({ enabled: true, slug: "round-trip", title: "T" });
    await repository.save(project);
    expect((await repository.findById(project.id))!.toState()).toEqual(project.toState());
    expect((await repository.findByStatusPageSlug("round-trip"))!.id).toBe(project.id);
  });

  it("keeps two simultaneous edits of different fields", async () => {
    const repository = new DrizzleProjectRepository(db);
    const { id } = Project.create("x");
    await db.insert(projects).values({ id, name: "Shop" });

    const first = (await repository.findById(id))!;
    const second = (await repository.findById(id))!;
    first.updateDetails({ name: "Renamed" });
    second.configureStatusPage({ enabled: true, slug: "both" });
    await repository.save(first);
    await repository.save(second);

    const [row] = await db.select().from(projects).where(eq(projects.id, id));
    expect(row).toMatchObject({ name: "Renamed", statusPageSlug: "both" });
  });

  it("does not bring back a project deleted while it was being edited", async () => {
    const repository = new DrizzleProjectRepository(db);
    const project = Project.create("Gone");
    await repository.save(project);
    await repository.delete(project.id);
    project.updateDetails({ name: "Back" });
    await expect(repository.save(project)).rejects.toThrow("does not exist");
    expect(await repository.findById(project.id)).toBeNull();
  });
});

describe("DrizzleProjectMemberRepository", () => {
  it("does not bring back a member removed while their role was being changed", async () => {
    const [user] = await db
      .insert(users)
      .values({ email: "m@example.com", password: "x" })
      .returning();
    const project = Project.create("Members");
    await new DrizzleProjectRepository(db).save(project);
    const repository = new DrizzleProjectMemberRepository(db);
    const member = ProjectMember.create(project.id, user!, "viewer");
    await repository.save(member);
    expect((await repository.findByUser(project.id, user!.id))!.toState()).toEqual(member.toState());

    await repository.delete(member.id);
    member.changeRole("admin");
    await repository.save(member);
    expect(await db.$count(projectMembers)).toBe(0);
  });
});
