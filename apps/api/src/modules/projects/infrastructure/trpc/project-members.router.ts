import { protectedProcedure, router } from "@/trpc";
import { AddProjectMemberCommand } from "@/modules/projects/application/commands/add-project-member.command";
import { RemoveProjectMemberCommand } from "@/modules/projects/application/commands/remove-project-member.command";
import { UpdateProjectMemberRoleCommand } from "@/modules/projects/application/commands/update-project-member-role.command";
import { GetMyProjectRoleQuery } from "@/modules/projects/application/queries/get-my-project-role.query";
import { ListAvailableUsersQuery } from "@/modules/projects/application/queries/list-available-users.query";
import { ListProjectMembersQuery } from "@/modules/projects/application/queries/list-project-members.query";
import { addProjectMemberDto } from "@/modules/projects/infrastructure/trpc/dto/add-project-member.dto";
import { byIdDto, byProjectIdDto } from "@/modules/projects/infrastructure/trpc/dto/project-id.dto";
import { updateProjectMemberRoleDto } from "@/modules/projects/infrastructure/trpc/dto/update-project-member-role.dto";

import type { AddProjectMemberHandler } from "@/modules/projects/application/commands/add-project-member.handler";
import type { RemoveProjectMemberHandler } from "@/modules/projects/application/commands/remove-project-member.handler";
import type { UpdateProjectMemberRoleHandler } from "@/modules/projects/application/commands/update-project-member-role.handler";
import type { GetMyProjectRoleHandler } from "@/modules/projects/application/queries/get-my-project-role.handler";
import type { ListAvailableUsersHandler } from "@/modules/projects/application/queries/list-available-users.handler";
import type { ListProjectMembersHandler } from "@/modules/projects/application/queries/list-project-members.handler";

interface ProjectMemberHandlersI {
  list: ListProjectMembersHandler;
  myRole: GetMyProjectRoleHandler;
  availableUsers: ListAvailableUsersHandler;
  add: AddProjectMemberHandler;
  updateRole: UpdateProjectMemberRoleHandler;
  remove: RemoveProjectMemberHandler;
}

export const createProjectMembersRouter = (handlers: ProjectMemberHandlersI) =>
  router({
    list: protectedProcedure
      .input(byProjectIdDto)
      .query(({ ctx, input }) =>
        handlers.list.execute(new ListProjectMembersQuery(ctx, input.projectId)),
      ),

    add: protectedProcedure
      .input(addProjectMemberDto)
      .mutation(({ ctx, input }) =>
        handlers.add.execute(
          new AddProjectMemberCommand(ctx, input.projectId, input.userId, input.role),
        ),
      ),

    updateRole: protectedProcedure
      .input(updateProjectMemberRoleDto)
      .mutation(({ ctx, input }) =>
        handlers.updateRole.execute(new UpdateProjectMemberRoleCommand(ctx, input.id, input.role)),
      ),

    remove: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.remove.execute(new RemoveProjectMemberCommand(ctx, input.id));
      return { success: true };
    }),

    myRole: protectedProcedure.input(byProjectIdDto).query(async ({ ctx, input }) => ({
      role: await handlers.myRole.execute(new GetMyProjectRoleQuery(ctx, input.projectId)),
    })),

    availableUsers: protectedProcedure
      .input(byProjectIdDto)
      .query(({ ctx, input }) =>
        handlers.availableUsers.execute(new ListAvailableUsersQuery(ctx, input.projectId)),
      ),
  });
