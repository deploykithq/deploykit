import { addDomainSchema, createApplicationSchema } from "@deploykit/shared";

import { protectedProcedure, router } from "../../../../trpc";
import { AddDomainCommand } from "../../application/commands/add-domain.command";
import { CreateApplicationCommand } from "../../application/commands/create-application.command";
import { DeleteApplicationCommand } from "../../application/commands/delete-application.command";
import { DeletePreviewCommand } from "../../application/commands/delete-preview.command";
import { DeployApplicationCommand } from "../../application/commands/deploy-application.command";
import { DeployBranchCommand } from "../../application/commands/deploy-branch.command";
import { RemoveDomainCommand } from "../../application/commands/remove-domain.command";
import { RollbackApplicationCommand } from "../../application/commands/rollback-application.command";
import { SetMaintenanceCommand } from "../../application/commands/set-maintenance.command";
import { StartApplicationCommand } from "../../application/commands/start-application.command";
import { StopApplicationCommand } from "../../application/commands/stop-application.command";
import { UpdateApplicationCommand } from "../../application/commands/update-application.command";
import { UpdateEnvironmentCommand } from "../../application/commands/update-environment.command";
import { GetApplicationLogsQuery } from "../../application/queries/get-application-logs.query";
import { GetApplicationStatsQuery } from "../../application/queries/get-application-stats.query";
import { GetApplicationQuery } from "../../application/queries/get-application.query";
import { ListApplicationInstancesQuery } from "../../application/queries/list-application-instances.query";
import { ListDeploymentsQuery } from "../../application/queries/list-deployments.query";
import { ListPreviewsQuery } from "../../application/queries/list-previews.query";
import { byIdDto } from "./dto/application-id.dto";
import { applicationLogsDto } from "./dto/application-logs.dto";
import { deployBranchDto } from "./dto/deploy-branch.dto";
import { listPreviewsDto } from "./dto/list-previews.dto";
import { removeDomainDto } from "./dto/remove-domain.dto";
import { rollbackApplicationDto } from "./dto/rollback-application.dto";
import { setMaintenanceDto } from "./dto/set-maintenance.dto";
import { updateApplicationDto } from "./dto/update-application.dto";
import { updateEnvironmentDto } from "./dto/update-environment.dto";

import type { DeploymentT } from "../../../../db/schema/index";
import type { AddDomainHandler } from "../../application/commands/add-domain.handler";
import type { CreateApplicationHandler } from "../../application/commands/create-application.handler";
import type { DeleteApplicationHandler } from "../../application/commands/delete-application.handler";
import type { DeletePreviewHandler } from "../../application/commands/delete-preview.handler";
import type { DeployApplicationHandler } from "../../application/commands/deploy-application.handler";
import type { DeployBranchHandler } from "../../application/commands/deploy-branch.handler";
import type { RemoveDomainHandler } from "../../application/commands/remove-domain.handler";
import type { RollbackApplicationHandler } from "../../application/commands/rollback-application.handler";
import type { SetMaintenanceHandler } from "../../application/commands/set-maintenance.handler";
import type { StartApplicationHandler } from "../../application/commands/start-application.handler";
import type { StopApplicationHandler } from "../../application/commands/stop-application.handler";
import type { UpdateApplicationHandler } from "../../application/commands/update-application.handler";
import type { UpdateEnvironmentHandler } from "../../application/commands/update-environment.handler";
import type { GetApplicationLogsHandler } from "../../application/queries/get-application-logs.handler";
import type { GetApplicationStatsHandler } from "../../application/queries/get-application-stats.handler";
import type { GetApplicationHandler } from "../../application/queries/get-application.handler";
import type { ListApplicationInstancesHandler } from "../../application/queries/list-application-instances.handler";
import type { ListDeploymentsHandler } from "../../application/queries/list-deployments.handler";
import type { ListPreviewsHandler } from "../../application/queries/list-previews.handler";
import type {
  ApplicationDetailView,
  PreviewView,
} from "../persistence/drizzle-application.read-model";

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
