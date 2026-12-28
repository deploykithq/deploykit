import {
  addComposeDomainSchema,
  createComposeSchema,
  deployTemplateSchema,
  updateComposeEnvVarsSchema,
  updateComposeFileSchema,
} from "@deploykit/shared";

import { protectedProcedure, router } from "@/trpc";
import { AddStackDomainCommand } from "@/modules/compose/application/commands/add-stack-domain.command";
import { CreateStackCommand } from "@/modules/compose/application/commands/create-stack.command";
import { DeleteStackCommand } from "@/modules/compose/application/commands/delete-stack.command";
import { DeployStackCommand } from "@/modules/compose/application/commands/deploy-stack.command";
import { DeployTemplateCommand } from "@/modules/compose/application/commands/deploy-template.command";
import { RemoveStackDomainCommand } from "@/modules/compose/application/commands/remove-stack-domain.command";
import { RunStackCommand } from "@/modules/compose/application/commands/run-stack.command";
import { UpdateComposeFileCommand } from "@/modules/compose/application/commands/update-compose-file.command";
import { UpdateStackEnvironmentCommand } from "@/modules/compose/application/commands/update-stack-environment.command";
import { GetContainerLogsQuery } from "@/modules/compose/application/queries/get-container-logs.query";
import { GetStackQuery } from "@/modules/compose/application/queries/get-stack.query";
import { ListStackContainersQuery } from "@/modules/compose/application/queries/list-stack-containers.query";
import { ListStackDeploymentsQuery } from "@/modules/compose/application/queries/list-stack-deployments.query";
import { ListStacksQuery } from "@/modules/compose/application/queries/list-stacks.query";
import { containerLogsDto } from "@/modules/compose/infrastructure/trpc/dto/container-logs.dto";
import { deployStackDto } from "@/modules/compose/infrastructure/trpc/dto/deploy-stack.dto";
import { listDeploymentsDto } from "@/modules/compose/infrastructure/trpc/dto/list-deployments.dto";
import { listStacksDto } from "@/modules/compose/infrastructure/trpc/dto/list-stacks.dto";
import { removeDomainDto } from "@/modules/compose/infrastructure/trpc/dto/remove-domain.dto";
import { byIdDto } from "@/modules/compose/infrastructure/trpc/dto/stack-id.dto";

import type { AddStackDomainHandler } from "@/modules/compose/application/commands/add-stack-domain.handler";
import type { CreateStackHandler } from "@/modules/compose/application/commands/create-stack.handler";
import type { DeleteStackHandler } from "@/modules/compose/application/commands/delete-stack.handler";
import type { DeployStackHandler } from "@/modules/compose/application/commands/deploy-stack.handler";
import type { DeployTemplateHandler } from "@/modules/compose/application/commands/deploy-template.handler";
import type { RemoveStackDomainHandler } from "@/modules/compose/application/commands/remove-stack-domain.handler";
import type { RunStackHandler } from "@/modules/compose/application/commands/run-stack.handler";
import type { UpdateComposeFileHandler } from "@/modules/compose/application/commands/update-compose-file.handler";
import type { UpdateStackEnvironmentHandler } from "@/modules/compose/application/commands/update-stack-environment.handler";
import type { GetContainerLogsHandler } from "@/modules/compose/application/queries/get-container-logs.handler";
import type { GetStackHandler } from "@/modules/compose/application/queries/get-stack.handler";
import type { ListStackContainersHandler } from "@/modules/compose/application/queries/list-stack-containers.handler";
import type { ListStackDeploymentsHandler } from "@/modules/compose/application/queries/list-stack-deployments.handler";
import type { ListStacksHandler } from "@/modules/compose/application/queries/list-stacks.handler";
import type { StackDetail } from "@/modules/compose/application/queries/stack.read-model";

interface ComposeHandlersI<TSummary, TDetail extends StackDetail, TDeployment> {
  run: RunStackHandler;
  list: ListStacksHandler<TSummary>;
  byId: GetStackHandler<TDetail>;
  containers: ListStackContainersHandler;
  containerLogs: GetContainerLogsHandler;
  deployments: ListStackDeploymentsHandler<TDeployment>;
  create: CreateStackHandler;
  deployFromTemplate: DeployTemplateHandler;
  updateComposeFile: UpdateComposeFileHandler;
  updateEnvVars: UpdateStackEnvironmentHandler;
  addDomain: AddStackDomainHandler;
  removeDomain: RemoveStackDomainHandler;
  deploy: DeployStackHandler;
  delete: DeleteStackHandler;
}

/**
 * Every procedure is a `protectedProcedure`: the global role does not matter
 * here, and each handler checks the caller's role in the project.
 */
export const createComposeRouter = <TSummary, TDetail extends StackDetail, TDeployment>(
  handlers: ComposeHandlersI<TSummary, TDetail, TDeployment>,
) =>
  router({
    list: protectedProcedure
      .input(listStacksDto)
      .query(({ ctx, input }) => handlers.list.execute(new ListStacksQuery(ctx, input.projectId))),

    byId: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) => handlers.byId.execute(new GetStackQuery(ctx, input.id))),

    containers: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) =>
        handlers.containers.execute(new ListStackContainersQuery(ctx, input.id)),
      ),

    containerLogs: protectedProcedure
      .input(containerLogsDto)
      .query(({ ctx, input }) =>
        handlers.containerLogs.execute(
          new GetContainerLogsQuery(ctx, input.id, input.containerId, input.tail),
        ),
      ),

    deployments: protectedProcedure
      .input(listDeploymentsDto)
      .query(({ ctx, input }) =>
        handlers.deployments.execute(new ListStackDeploymentsQuery(ctx, input.id, input.limit)),
      ),

    create: protectedProcedure
      .input(createComposeSchema)
      .mutation(({ ctx, input }) => handlers.create.execute(new CreateStackCommand(ctx, input))),

    deployFromTemplate: protectedProcedure
      .input(deployTemplateSchema)
      .mutation(({ ctx, input }) =>
        handlers.deployFromTemplate.execute(new DeployTemplateCommand(ctx, input)),
      ),

    updateComposeFile: protectedProcedure
      .input(updateComposeFileSchema)
      .mutation(async ({ ctx, input }) => {
        await handlers.updateComposeFile.execute(
          new UpdateComposeFileCommand(ctx, input.id, input.composeFile),
        );
        return { success: true };
      }),

    updateEnvVars: protectedProcedure
      .input(updateComposeEnvVarsSchema)
      .mutation(async ({ ctx, input }) => {
        await handlers.updateEnvVars.execute(
          new UpdateStackEnvironmentCommand(ctx, input.id, input.envVars),
        );
        return { success: true };
      }),

    addDomain: protectedProcedure
      .input(addComposeDomainSchema)
      .mutation(({ ctx, input: { id, ...domain } }) =>
        handlers.addDomain.execute(new AddStackDomainCommand(ctx, id, domain)),
      ),

    removeDomain: protectedProcedure.input(removeDomainDto).mutation(async ({ ctx, input }) => {
      await handlers.removeDomain.execute(new RemoveStackDomainCommand(ctx, input.domainId));
      return { success: true };
    }),

    deploy: protectedProcedure
      .input(deployStackDto)
      .mutation(({ ctx, input }) =>
        handlers.deploy.execute(new DeployStackCommand(ctx, input.id, input.mode)),
      ),

    stop: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.run.execute(new RunStackCommand(ctx, input.id, "stop"));
      return { success: true };
    }),

    start: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.run.execute(new RunStackCommand(ctx, input.id, "start"));
      return { success: true };
    }),

    restart: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.run.execute(new RunStackCommand(ctx, input.id, "restart"));
      return { success: true };
    }),

    delete: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.delete.execute(new DeleteStackCommand(ctx, input.id));
      return { success: true };
    }),
  });
