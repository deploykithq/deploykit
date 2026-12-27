/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "../../db/index";
import { invalidateRepositoryCache } from "../../services/github-app";
import { aesSecretBox as secretBox } from "../../shared/infrastructure/aes-secret-box";
import { createAuditLog } from "../../shared/infrastructure/audit.adapter";
import { projectAccess } from "../projects/infrastructure/persistence/drizzle-project-access";
import { AppRegistrar } from "./application/app-registrar";
import { CompleteManifestHandler } from "./application/commands/complete-manifest.handler";
import { ConnectAppHandler } from "./application/commands/connect-app.handler";
import { DisconnectAppHandler } from "./application/commands/disconnect-app.handler";
import { FollowInstallationsHandler } from "./application/commands/follow-installations.handler";
import { SyncInstallationHandler } from "./application/commands/sync-installation.handler";
import { SyncInstallationsHandler } from "./application/commands/sync-installations.handler";
import { TestAppHandler } from "./application/commands/test-app.handler";
import { BrowseRepositoriesHandler } from "./application/queries/browse-repositories.handler";
import { GetGithubStatusHandler } from "./application/queries/get-github-status.handler";
import { DrizzleGithubAppRepository } from "./infrastructure/persistence/drizzle-github-app.repository";
import { DrizzleInstallationRepository } from "./infrastructure/persistence/drizzle-installation.repository";
import { manifestAppRegistration as registration } from "./infrastructure/runtime/manifest-app-registration";
import { pemPrivateKeys as keys } from "./infrastructure/runtime/pem-private-keys";
import { restGithubApi as api } from "./infrastructure/runtime/rest-github-api";
import { createGithubRouter } from "./infrastructure/trpc/github.router";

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
