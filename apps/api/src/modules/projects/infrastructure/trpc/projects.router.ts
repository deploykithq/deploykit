import { createProjectSchema } from "@deploykit/shared";

import { adminProcedure, operatorProcedure, protectedProcedure, router } from "@/trpc";
import { CreateProjectCommand } from "@/modules/projects/application/commands/create-project.command";
import { DeleteProjectCommand } from "@/modules/projects/application/commands/delete-project.command";
import { UpdateProjectCommand } from "@/modules/projects/application/commands/update-project.command";
import { UpdateStatusPageCommand } from "@/modules/projects/application/commands/update-status-page.command";
import { GetProjectQuery } from "@/modules/projects/application/queries/get-project.query";
import { ListProjectsQuery } from "@/modules/projects/application/queries/list-projects.query";
import { byIdDto } from "@/modules/projects/infrastructure/trpc/dto/project-id.dto";
import { updateProjectDto } from "@/modules/projects/infrastructure/trpc/dto/update-project.dto";
import { updateStatusPageDto } from "@/modules/projects/infrastructure/trpc/dto/update-status-page.dto";

import type { CreateProjectHandler } from "@/modules/projects/application/commands/create-project.handler";
import type { DeleteProjectHandler } from "@/modules/projects/application/commands/delete-project.handler";
import type { UpdateProjectHandler } from "@/modules/projects/application/commands/update-project.handler";
import type { UpdateStatusPageHandler } from "@/modules/projects/application/commands/update-status-page.handler";
import type { GetProjectHandler } from "@/modules/projects/application/queries/get-project.handler";
import type { ListProjectsHandler } from "@/modules/projects/application/queries/list-projects.handler";
import type {
  ProjectDetailView,
  ProjectSummaryView,
} from "@/modules/projects/infrastructure/persistence/drizzle-project.read-model";

interface ProjectHandlersI {
  list: ListProjectsHandler<ProjectSummaryView>;
  get: GetProjectHandler<ProjectDetailView>;
  create: CreateProjectHandler;
  update: UpdateProjectHandler;
  updateStatusPage: UpdateStatusPageHandler;
  delete: DeleteProjectHandler;
}

export const createProjectsRouter = (handlers: ProjectHandlersI) =>
  router({
    list: protectedProcedure.query(({ ctx }) => handlers.list.execute(new ListProjectsQuery(ctx))),

    byId: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) => handlers.get.execute(new GetProjectQuery(ctx, input.id))),

    create: operatorProcedure
      .input(createProjectSchema)
      .mutation(({ ctx, input }) =>
        handlers.create.execute(new CreateProjectCommand(ctx, input.name, input.description)),
      ),

    update: operatorProcedure
      .input(updateProjectDto)
      .mutation(({ ctx, input: { id, ...details } }) =>
        handlers.update.execute(new UpdateProjectCommand(ctx, id, details)),
      ),

    updateStatusPage: operatorProcedure
      .input(updateStatusPageDto)
      .mutation(({ ctx, input: { id, ...page } }) =>
        handlers.updateStatusPage.execute(new UpdateStatusPageCommand(ctx, id, page)),
      ),

    delete: adminProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.delete.execute(new DeleteProjectCommand(ctx, input.id));
      return { success: true };
    }),
  });
