import { adminProcedure, protectedProcedure, router } from "../../../../trpc";
import { CompleteManifestCommand } from "../../application/commands/complete-manifest.command";
import { ConnectAppCommand } from "../../application/commands/connect-app.command";
import { DisconnectAppCommand } from "../../application/commands/disconnect-app.command";
import { SyncInstallationsCommand } from "../../application/commands/sync-installations.command";
import { appIdDto, disconnectDto } from "./dto/app-id.dto";
import { listBranchesDto, listInstallationsDto, listRepositoriesDto } from "./dto/browse.dto";
import { connectExistingDto } from "./dto/connect-existing.dto";
import { completeManifestDto, startManifestDto } from "./dto/manifest.dto";
import { syncInstallationDto } from "./dto/sync-installation.dto";

import type { CompleteManifestHandler } from "../../application/commands/complete-manifest.handler";
import type { ConnectAppHandler } from "../../application/commands/connect-app.handler";
import type { DisconnectAppHandler } from "../../application/commands/disconnect-app.handler";
import type { SyncInstallationHandler } from "../../application/commands/sync-installation.handler";
import type { SyncInstallationsHandler } from "../../application/commands/sync-installations.handler";
import type { TestAppHandler } from "../../application/commands/test-app.handler";
import type { BrowseRepositoriesHandler } from "../../application/queries/browse-repositories.handler";
import type { GetGithubStatusHandler } from "../../application/queries/get-github-status.handler";
import type { AppRegistration } from "../../domain/app-registration";

interface GithubHandlersI {
  status: GetGithubStatusHandler;
  /** Without rules of its own, so it is called directly. */
  registration: AppRegistration;
  completeManifest: CompleteManifestHandler;
  connectExisting: ConnectAppHandler;
  test: TestAppHandler;
  syncInstallation: SyncInstallationHandler;
  syncInstallations: SyncInstallationsHandler;
  disconnect: DisconnectAppHandler;
  browse: BrowseRepositoriesHandler;
}

/** Apps belong to the instance; picking a repository is up to each project. */
export const createGithubRouter = (handlers: GithubHandlersI) =>
  router({
    status: protectedProcedure.query(({ ctx }) => handlers.status.execute(ctx)),

    startManifest: adminProcedure
      .input(startManifestDto)
      .mutation(({ ctx, input }) => handlers.registration.start(ctx.user.id, input)),

    completeManifest: adminProcedure
      .input(completeManifestDto)
      .mutation(({ ctx, input }) =>
        handlers.completeManifest.execute(
          new CompleteManifestCommand(ctx, input.code, input.state),
        ),
      ),

    connectExisting: adminProcedure
      .input(connectExistingDto)
      .mutation(({ ctx, input }) =>
        handlers.connectExisting.execute(new ConnectAppCommand(ctx, input)),
      ),

    test: adminProcedure
      .input(appIdDto)
      .mutation(({ input }) => handlers.test.execute(input.appId)),

    syncInstallation: adminProcedure
      .input(syncInstallationDto)
      .mutation(({ input }) => handlers.syncInstallation.execute(input.installationId)),

    syncInstallations: adminProcedure
      .input(appIdDto)
      .mutation(({ ctx, input }) =>
        handlers.syncInstallations.execute(new SyncInstallationsCommand(ctx, input.appId)),
      ),

    disconnect: adminProcedure
      .input(disconnectDto)
      .mutation(({ ctx, input }) =>
        handlers.disconnect.execute(new DisconnectAppCommand(ctx, input.appId, input.confirm)),
      ),

    listInstallations: protectedProcedure
      .input(listInstallationsDto)
      .query(({ ctx, input }) => handlers.browse.installations(ctx, input.projectId)),

    listRepositories: protectedProcedure
      .input(listRepositoriesDto)
      .query(({ ctx, input }) =>
        handlers.browse.repositories(ctx, input.projectId, input.installationId),
      ),

    listBranches: protectedProcedure
      .input(listBranchesDto)
      .query(({ ctx, input }) =>
        handlers.browse.branches(ctx, input.projectId, input.installationId, input.repoFullName),
      ),
  });
