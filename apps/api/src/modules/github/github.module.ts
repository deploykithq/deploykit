/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import { invalidateRepositoryCache } from "@/modules/github/infrastructure/runtime/github-app";
import { aesSecretBox as secretBox } from "@/shared/infrastructure/security/aes-secret-box";
import { createAuditLog } from "@/shared/infrastructure/audit/audit.adapter";
import { projectAccess } from "@/modules/projects/projects.api";
import { AppRegistrar } from "@/modules/github/application/app-registrar";
import { CompleteManifestHandler } from "@/modules/github/application/commands/complete-manifest.handler";
import { ConnectAppHandler } from "@/modules/github/application/commands/connect-app.handler";
import { DisconnectAppHandler } from "@/modules/github/application/commands/disconnect-app.handler";
import { FollowInstallationsHandler } from "@/modules/github/application/commands/follow-installations.handler";
import { SyncInstallationHandler } from "@/modules/github/application/commands/sync-installation.handler";
import { SyncInstallationsHandler } from "@/modules/github/application/commands/sync-installations.handler";
import { TestAppHandler } from "@/modules/github/application/commands/test-app.handler";
import { BrowseRepositoriesHandler } from "@/modules/github/application/queries/browse-repositories.handler";
import { GetGithubStatusHandler } from "@/modules/github/application/queries/get-github-status.handler";
import { DrizzleGithubAppRepository } from "@/modules/github/infrastructure/persistence/drizzle-github-app.repository";
import { DrizzleInstallationRepository } from "@/modules/github/infrastructure/persistence/drizzle-installation.repository";
import { manifestAppRegistration as registration } from "@/modules/github/infrastructure/runtime/manifest-app-registration";
import { pemPrivateKeys as keys } from "@/modules/github/infrastructure/runtime/pem-private-keys";
import { restGithubApi as api } from "@/modules/github/infrastructure/runtime/rest-github-api";
import { createGithubRouter } from "@/modules/github/infrastructure/trpc/github.router";

const audit = createAuditLog(db);
const apps = new DrizzleGithubAppRepository(db);
const installations = new DrizzleInstallationRepository(db);
const registrar = new AppRegistrar(apps, secretBox, audit);

export const githubRouter = createGithubRouter({
  status: new GetGithubStatusHandler(apps, installations),
  registration,
  completeManifest: new CompleteManifestHandler(registration, registrar),
  connectExisting: new ConnectAppHandler(apps, keys, api, secretBox, registrar),
  test: new TestAppHandler(apps, api),
  syncInstallation: new SyncInstallationHandler(apps, installations, api),
  syncInstallations: new SyncInstallationsHandler(apps, installations, api, audit),
  disconnect: new DisconnectAppHandler(apps, audit),
  browse: new BrowseRepositoriesHandler(projectAccess, installations, api),
});

/** For the webhook. */
export const followInstallations = new FollowInstallationsHandler(installations, {
  forget: invalidateRepositoryCache,
});
