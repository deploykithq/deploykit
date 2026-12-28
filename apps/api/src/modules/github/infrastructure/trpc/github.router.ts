import { adminProcedure, protectedProcedure, router } from "@/trpc";
import { CompleteManifestCommand } from "@/modules/github/application/commands/complete-manifest.command";
import { ConnectAppCommand } from "@/modules/github/application/commands/connect-app.command";
import { DisconnectAppCommand } from "@/modules/github/application/commands/disconnect-app.command";
import { SyncInstallationsCommand } from "@/modules/github/application/commands/sync-installations.command";
import { appIdDto, disconnectDto } from "@/modules/github/infrastructure/trpc/dto/app-id.dto";
import {
  listBranchesDto,
  listInstallationsDto,
  listRepositoriesDto,
} from "@/modules/github/infrastructure/trpc/dto/browse.dto";
import { connectExistingDto } from "@/modules/github/infrastructure/trpc/dto/connect-existing.dto";
import {
  completeManifestDto,
  startManifestDto,
} from "@/modules/github/infrastructure/trpc/dto/manifest.dto";
import { syncInstallationDto } from "@/modules/github/infrastructure/trpc/dto/sync-installation.dto";

import type { CompleteManifestHandler } from "@/modules/github/application/commands/complete-manifest.handler";
import type { ConnectAppHandler } from "@/modules/github/application/commands/connect-app.handler";
import type { DisconnectAppHandler } from "@/modules/github/application/commands/disconnect-app.handler";
import type { SyncInstallationHandler } from "@/modules/github/application/commands/sync-installation.handler";
import type { SyncInstallationsHandler } from "@/modules/github/application/commands/sync-installations.handler";
import type { TestAppHandler } from "@/modules/github/application/commands/test-app.handler";
import type { BrowseRepositoriesHandler } from "@/modules/github/application/queries/browse-repositories.handler";
import type { GetGithubStatusHandler } from "@/modules/github/application/queries/get-github-status.handler";
import type { AppRegistration } from "@/modules/github/domain/app-registration";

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
