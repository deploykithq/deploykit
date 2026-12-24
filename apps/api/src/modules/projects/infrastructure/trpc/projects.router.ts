import { createProjectSchema } from "@deploykit/shared";

import { adminProcedure, operatorProcedure, protectedProcedure, router } from "../../../../trpc";
import { CreateProjectCommand } from "../../application/commands/create-project.command";
import { DeleteProjectCommand } from "../../application/commands/delete-project.command";
import { UpdateProjectCommand } from "../../application/commands/update-project.command";
import { UpdateStatusPageCommand } from "../../application/commands/update-status-page.command";
import { GetProjectQuery } from "../../application/queries/get-project.query";
import { ListProjectsQuery } from "../../application/queries/list-projects.query";
import { byIdDto } from "./dto/project-id.dto";
import { updateProjectDto } from "./dto/update-project.dto";
import { updateStatusPageDto } from "./dto/update-status-page.dto";

import type { CreateProjectHandler } from "../../application/commands/create-project.handler";
import type { DeleteProjectHandler } from "../../application/commands/delete-project.handler";
import type { UpdateProjectHandler } from "../../application/commands/update-project.handler";
import type { UpdateStatusPageHandler } from "../../application/commands/update-status-page.handler";
import type { GetProjectHandler } from "../../application/queries/get-project.handler";
import type { ListProjectsHandler } from "../../application/queries/list-projects.handler";
import type {
  ProjectDetailView,
  ProjectSummaryView,
} from "../persistence/drizzle-project.read-model";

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
