/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import { createAuditLog } from "@/shared/infrastructure/audit/audit.adapter";
import { AddProjectMemberHandler } from "@/modules/projects/application/commands/add-project-member.handler";
import { CreateProjectHandler } from "@/modules/projects/application/commands/create-project.handler";
import { DeleteProjectHandler } from "@/modules/projects/application/commands/delete-project.handler";
import { RemoveProjectMemberHandler } from "@/modules/projects/application/commands/remove-project-member.handler";
import { UpdateProjectMemberRoleHandler } from "@/modules/projects/application/commands/update-project-member-role.handler";
import { UpdateProjectHandler } from "@/modules/projects/application/commands/update-project.handler";
import { UpdateStatusPageHandler } from "@/modules/projects/application/commands/update-status-page.handler";
import { GetMyProjectRoleHandler } from "@/modules/projects/application/queries/get-my-project-role.handler";
import { GetProjectHandler } from "@/modules/projects/application/queries/get-project.handler";
import { ListAvailableUsersHandler } from "@/modules/projects/application/queries/list-available-users.handler";
import { ListProjectMembersHandler } from "@/modules/projects/application/queries/list-project-members.handler";
import { ListProjectsHandler } from "@/modules/projects/application/queries/list-projects.handler";
import { projectAccess as access } from "@/modules/projects/infrastructure/persistence/drizzle-project-access";
import { DrizzleProjectMemberReadModel } from "@/modules/projects/infrastructure/persistence/drizzle-project-member.read-model";
import { DrizzleProjectMemberRepository } from "@/modules/projects/infrastructure/persistence/drizzle-project-member.repository";
import { DrizzleProjectReadModel } from "@/modules/projects/infrastructure/persistence/drizzle-project.read-model";
import { DrizzleProjectRepository } from "@/modules/projects/infrastructure/persistence/drizzle-project.repository";
import { DrizzleUserDirectory } from "@/modules/projects/infrastructure/persistence/drizzle-user-directory";
import { DockerProjectServices } from "@/modules/projects/infrastructure/runtime/docker-project-services";
import { createProjectMembersRouter } from "@/modules/projects/infrastructure/trpc/project-members.router";
import { createProjectsRouter } from "@/modules/projects/infrastructure/trpc/projects.router";

const audit = createAuditLog(db);
const users = new DrizzleUserDirectory(db);
const projects = new DrizzleProjectRepository(db);
const members = new DrizzleProjectMemberRepository(db);
const projectViews = new DrizzleProjectReadModel(db);
const memberViews = new DrizzleProjectMemberReadModel(db);

export const projectRouter = createProjectsRouter({
  list: new ListProjectsHandler(access, projectViews),
  get: new GetProjectHandler(access, projectViews),
  create: new CreateProjectHandler(projects, members, audit),
  update: new UpdateProjectHandler(access, projects, audit),
  updateStatusPage: new UpdateStatusPageHandler(access, projects, audit),
  delete: new DeleteProjectHandler(projects, new DockerProjectServices(db), audit),
});

export const projectMemberRouter = createProjectMembersRouter({
  list: new ListProjectMembersHandler(access, memberViews),
  myRole: new GetMyProjectRoleHandler(access),
  availableUsers: new ListAvailableUsersHandler(access, memberViews, users),
  add: new AddProjectMemberHandler(access, members, users, audit),
  updateRole: new UpdateProjectMemberRoleHandler(access, members, users, audit),
  remove: new RemoveProjectMemberHandler(access, members, users, audit),
});
