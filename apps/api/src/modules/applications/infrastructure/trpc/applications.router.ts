import { addDomainSchema, createApplicationSchema } from "@deploykit/shared";

import { protectedProcedure, router } from "@/trpc";
import { AddDomainCommand } from "@/modules/applications/application/commands/add-domain.command";
import { CreateApplicationCommand } from "@/modules/applications/application/commands/create-application.command";
import { DeleteApplicationCommand } from "@/modules/applications/application/commands/delete-application.command";
import { DeletePreviewCommand } from "@/modules/applications/application/commands/delete-preview.command";
import { DeployApplicationCommand } from "@/modules/applications/application/commands/deploy-application.command";
import { DeployBranchCommand } from "@/modules/applications/application/commands/deploy-branch.command";
import { RemoveDomainCommand } from "@/modules/applications/application/commands/remove-domain.command";
import { RollbackApplicationCommand } from "@/modules/applications/application/commands/rollback-application.command";
import { SetMaintenanceCommand } from "@/modules/applications/application/commands/set-maintenance.command";
import { StartApplicationCommand } from "@/modules/applications/application/commands/start-application.command";
import { StopApplicationCommand } from "@/modules/applications/application/commands/stop-application.command";
import { UpdateApplicationCommand } from "@/modules/applications/application/commands/update-application.command";
import { UpdateEnvironmentCommand } from "@/modules/applications/application/commands/update-environment.command";
import { GetApplicationLogsQuery } from "@/modules/applications/application/queries/get-application-logs.query";
import { GetApplicationStatsQuery } from "@/modules/applications/application/queries/get-application-stats.query";
import { GetApplicationQuery } from "@/modules/applications/application/queries/get-application.query";
import { ListApplicationInstancesQuery } from "@/modules/applications/application/queries/list-application-instances.query";
import { ListDeploymentsQuery } from "@/modules/applications/application/queries/list-deployments.query";
import { ListPreviewsQuery } from "@/modules/applications/application/queries/list-previews.query";
import { byIdDto } from "@/modules/applications/infrastructure/trpc/dto/application-id.dto";
import { applicationLogsDto } from "@/modules/applications/infrastructure/trpc/dto/application-logs.dto";
import { deployBranchDto } from "@/modules/applications/infrastructure/trpc/dto/deploy-branch.dto";
import { listPreviewsDto } from "@/modules/applications/infrastructure/trpc/dto/list-previews.dto";
import { removeDomainDto } from "@/modules/applications/infrastructure/trpc/dto/remove-domain.dto";
import { rollbackApplicationDto } from "@/modules/applications/infrastructure/trpc/dto/rollback-application.dto";
import { setMaintenanceDto } from "@/modules/applications/infrastructure/trpc/dto/set-maintenance.dto";
import { updateApplicationDto } from "@/modules/applications/infrastructure/trpc/dto/update-application.dto";
import { updateEnvironmentDto } from "@/modules/applications/infrastructure/trpc/dto/update-environment.dto";

import type { DeploymentT } from "@/db/schema/index";
import type { AddDomainHandler } from "@/modules/applications/application/commands/add-domain.handler";
import type { CreateApplicationHandler } from "@/modules/applications/application/commands/create-application.handler";
import type { DeleteApplicationHandler } from "@/modules/applications/application/commands/delete-application.handler";
import type { DeletePreviewHandler } from "@/modules/applications/application/commands/delete-preview.handler";
import type { DeployApplicationHandler } from "@/modules/applications/application/commands/deploy-application.handler";
import type { DeployBranchHandler } from "@/modules/applications/application/commands/deploy-branch.handler";
import type { RemoveDomainHandler } from "@/modules/applications/application/commands/remove-domain.handler";
import type { RollbackApplicationHandler } from "@/modules/applications/application/commands/rollback-application.handler";
import type { SetMaintenanceHandler } from "@/modules/applications/application/commands/set-maintenance.handler";
import type { StartApplicationHandler } from "@/modules/applications/application/commands/start-application.handler";
import type { StopApplicationHandler } from "@/modules/applications/application/commands/stop-application.handler";
import type { UpdateApplicationHandler } from "@/modules/applications/application/commands/update-application.handler";
import type { UpdateEnvironmentHandler } from "@/modules/applications/application/commands/update-environment.handler";
import type { GetApplicationLogsHandler } from "@/modules/applications/application/queries/get-application-logs.handler";
import type { GetApplicationStatsHandler } from "@/modules/applications/application/queries/get-application-stats.handler";
import type { GetApplicationHandler } from "@/modules/applications/application/queries/get-application.handler";
import type { ListApplicationInstancesHandler } from "@/modules/applications/application/queries/list-application-instances.handler";
import type { ListDeploymentsHandler } from "@/modules/applications/application/queries/list-deployments.handler";
import type { ListPreviewsHandler } from "@/modules/applications/application/queries/list-previews.handler";
import type {
  ApplicationDetailView,
  PreviewView,
} from "@/modules/applications/infrastructure/persistence/drizzle-application.read-model";

interface ApplicationHandlersI {
  get: GetApplicationHandler<ApplicationDetailView>;
  create: CreateApplicationHandler;
  update: UpdateApplicationHandler;
  delete: DeleteApplicationHandler;
  updateEnvironment: UpdateEnvironmentHandler;
  addDomain: AddDomainHandler;
  removeDomain: RemoveDomainHandler;
  deploy: DeployApplicationHandler;
  deployBranch: DeployBranchHandler;
  rollback: RollbackApplicationHandler;
  start: StartApplicationHandler;
  stop: StopApplicationHandler;
  setMaintenance: SetMaintenanceHandler;
  logs: GetApplicationLogsHandler;
  stats: GetApplicationStatsHandler;
  instances: ListApplicationInstancesHandler;
  listDeployments: ListDeploymentsHandler<DeploymentT>;
  listPreviews: ListPreviewsHandler<PreviewView>;
  deletePreview: DeletePreviewHandler;
}

/**
 * Every procedure is a `protectedProcedure`: the global role does not matter
 * here, and each handler checks the caller's role in the project.
 */
export const createApplicationsRouter = (handlers: ApplicationHandlersI) =>
  router({
    byId: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) => handlers.get.execute(new GetApplicationQuery(ctx, input.id))),

    create: protectedProcedure
      .input(createApplicationSchema)
      .mutation(({ ctx, input }) =>
        handlers.create.execute(new CreateApplicationCommand(ctx, input)),
      ),

    update: protectedProcedure
      .input(updateApplicationDto)
      .mutation(({ ctx, input: { id, ...changes } }) =>
        handlers.update.execute(new UpdateApplicationCommand(ctx, id, changes)),
      ),

    delete: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.delete.execute(new DeleteApplicationCommand(ctx, input.id));
      return { success: true };
    }),

    updateEnvVars: protectedProcedure
      .input(updateEnvironmentDto)
      .mutation(({ ctx, input }) =>
        handlers.updateEnvironment.execute(
          new UpdateEnvironmentCommand(ctx, input.id, input.envVars),
        ),
      ),

    addDomain: protectedProcedure
      .input(addDomainSchema)
      .mutation(({ ctx, input: { serviceId, ...domain } }) =>
        handlers.addDomain.execute(
          new AddDomainCommand(ctx, { applicationId: serviceId, ...domain }),
        ),
      ),

    removeDomain: protectedProcedure.input(removeDomainDto).mutation(async ({ ctx, input }) => {
      await handlers.removeDomain.execute(new RemoveDomainCommand(ctx, input.domainId));
      return { success: true };
    }),

    deploy: protectedProcedure
      .input(byIdDto)
      .mutation(({ ctx, input }) =>
        handlers.deploy.execute(new DeployApplicationCommand(ctx, input.id)),
      ),

    deployBranch: protectedProcedure
      .input(deployBranchDto)
      .mutation(({ ctx, input }) =>
        handlers.deployBranch.execute(new DeployBranchCommand(ctx, input.id, input.branch)),
      ),

    rollback: protectedProcedure
      .input(rollbackApplicationDto)
      .mutation(({ ctx, input }) =>
        handlers.rollback.execute(
          new RollbackApplicationCommand(ctx, input.applicationId, input.deploymentId),
        ),
      ),

    start: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.start.execute(new StartApplicationCommand(ctx, input.id));
      return { success: true };
    }),

    stop: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.stop.execute(new StopApplicationCommand(ctx, input.id));
      return { success: true };
    }),

    setMaintenance: protectedProcedure
      .input(setMaintenanceDto)
      .mutation(({ ctx, input }) =>
        handlers.setMaintenance.execute(
          new SetMaintenanceCommand(ctx, input.id, input.enabled, input.message),
        ),
      ),

    logs: protectedProcedure.input(applicationLogsDto).query(async ({ ctx, input }) => ({
      logs: await handlers.logs.execute(new GetApplicationLogsQuery(ctx, input.id, input.tail)),
    })),

    stats: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) =>
        handlers.stats.execute(new GetApplicationStatsQuery(ctx, input.id)),
      ),

    /** Running instances (replicas) of an app, for the status display. */
    instances: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) =>
        handlers.instances.execute(new ListApplicationInstancesQuery(ctx, input.id)),
      ),

    deployments: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) =>
        handlers.listDeployments.execute(new ListDeploymentsQuery(ctx, input.id)),
      ),

    listPreviews: protectedProcedure
      .input(listPreviewsDto)
      .query(({ ctx, input }) =>
        handlers.listPreviews.execute(new ListPreviewsQuery(ctx, input.parentId)),
      ),

    deletePreview: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.deletePreview.execute(new DeletePreviewCommand(ctx, input.id));
      return { success: true };
    }),
  });
