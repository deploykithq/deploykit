import { beforeEach, describe, expect, it } from "vitest";

import {
  actorWithRole,
  FixedProjectAccess,
  InMemoryAuditLog,
} from "../../../shared/application/in-memory";
import { Project } from "../../../../src/modules/projects/domain/project.entity";
import { AddProjectMemberCommand } from "../../../../src/modules/projects/application/commands/add-project-member.command";
import { AddProjectMemberHandler } from "../../../../src/modules/projects/application/commands/add-project-member.handler";
import { CreateProjectCommand } from "../../../../src/modules/projects/application/commands/create-project.command";
import { CreateProjectHandler } from "../../../../src/modules/projects/application/commands/create-project.handler";
import { DeleteProjectCommand } from "../../../../src/modules/projects/application/commands/delete-project.command";
import { DeleteProjectHandler } from "../../../../src/modules/projects/application/commands/delete-project.handler";
import { UpdateProjectCommand } from "../../../../src/modules/projects/application/commands/update-project.command";
import { UpdateProjectHandler } from "../../../../src/modules/projects/application/commands/update-project.handler";
import { UpdateStatusPageCommand } from "../../../../src/modules/projects/application/commands/update-status-page.command";
import { UpdateStatusPageHandler } from "../../../../src/modules/projects/application/commands/update-status-page.handler";
import {
  InMemoryProjectMemberRepository,
  InMemoryProjectRepository,
  InMemoryUserDirectory,
  RecordingProjectServices,
} from "./in-memory";

/** No database, no tRPC, no mocks: a handler and in-memory ports. */

let projects: InMemoryProjectRepository;
let members: InMemoryProjectMemberRepository;
let audit: InMemoryAuditLog;
let shop: Project;

const operator = actorWithRole("operator");

beforeEach(async () => {
  projects = new InMemoryProjectRepository();
  members = new InMemoryProjectMemberRepository();
  audit = new InMemoryAuditLog();
  shop = Project.create("Shop");
  await projects.save(shop);
});

describe("CreateProjectHandler", () => {
  const create = (role: string) =>
    new CreateProjectHandler(projects, members, audit).execute(
      new CreateProjectCommand(actorWithRole(role), "New"),
    );

  it("makes the creator its admin", async () => {
    const { id } = await create("operator");
    expect(projects.rows.get(id)?.name).toBe("New");
    expect(await members.findByUser(id, "operator-id")).toMatchObject({ role: "admin" });
  });

  it("adds no membership for a global admin", async () => {
    await create("admin");
    expect(members.rows.size).toBe(0);
  });
});

describe("UpdateProjectHandler", () => {
  it("changes nothing for a viewer of the project", async () => {
    const handler = new UpdateProjectHandler(new FixedProjectAccess("viewer"), projects, audit);
    await expect(
      handler.execute(new UpdateProjectCommand(operator, shop.id, { name: "X" })),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(projects.rows.get(shop.id)?.name).toBe("Shop");
    expect(audit.entries).toEqual([]);
  });
});

describe("UpdateStatusPageHandler", () => {
  it("does not take another project's slug", async () => {
    const other = Project.create("Other");
    other.configureStatusPage({ enabled: true, slug: "taken" });
    await projects.save(other);
    const handler = new UpdateStatusPageHandler(new FixedProjectAccess("admin"), projects, audit);
    const update = (projectId: string) =>
      handler.execute(
        new UpdateStatusPageCommand(operator, projectId, { enabled: true, slug: "taken" }),
      );

    await expect(update(shop.id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(projects.rows.get(shop.id)?.statusPageSlug).toBeNull();
    await expect(update(other.id)).resolves.toMatchObject({ statusPageSlug: "taken" });
  });
});

describe("DeleteProjectHandler", () => {
  const running = {
    applications: [{ id: "a", serverId: null }],
    databases: [{ containerId: "d", serverId: null }],
    stacks: [{ id: "s", name: "stack", serverId: null }],
    gameServers: [{ id: "g" }],
  };
  const remove = (services: RecordingProjectServices) =>
    new DeleteProjectHandler(projects, services, audit).execute(
      new DeleteProjectCommand(actorWithRole("admin"), shop.id),
    );

  it("goes on when a container cannot be removed", async () => {
    const services = new RecordingProjectServices(running, ["application a", "stack s", "game g"]);
    await remove(services);
    expect(services.log).toEqual([
      "application a",
      "database d",
      "stack s",
      "schedule g",
      "game g",
    ]);
    expect(projects.rows.size).toBe(0);
  });

  it("stops when a schedule cannot be removed", async () => {
    await expect(remove(new RecordingProjectServices(running, ["schedule g"]))).rejects.toThrow();
    expect(projects.rows.size).toBe(1);
    expect(audit.entries).toEqual([]);
  });
});

describe("AddProjectMemberHandler", () => {
  it("adds a user once", async () => {
    const user = { id: "u", email: "u@example.com", role: "viewer" };
    const handler = new AddProjectMemberHandler(
      new FixedProjectAccess("admin"),
      members,
      new InMemoryUserDirectory([user]),
      audit,
    );
    const add = () =>
      handler.execute(new AddProjectMemberCommand(operator, shop.id, "u", "operator"));

    await expect(add()).resolves.toMatchObject({ userId: "u", role: "operator" });
    await expect(add()).rejects.toMatchObject({ code: "CONFLICT" });
    expect(members.rows.size).toBe(1);
  });
});
