/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "../../db/index";
import { closePreview, deployCommit, openPreview } from "../applications/applications.module";
import { followInstallations } from "../github/github.module";
import { DeployPushHandler } from "./application/commands/deploy-push.handler";
import { PreviewPullRequestHandler } from "./application/commands/preview-pull-request.handler";
import { GithubDeliveries } from "./infrastructure/http/github-deliveries";
import { GithubSignatures, webhookTokens as tokens } from "./infrastructure/http/webhook-secrets";
import { createWebhookRoutes } from "./infrastructure/http/webhooks.routes";
import { DrizzleDeployables } from "./infrastructure/persistence/drizzle-deployables";

import type { Deployer } from "./domain/deployer";

export { registerJsonParser } from "./infrastructure/http/json-parser";

/** What webhooks trigger is up to the applications module. */
const deployer: Deployer = {
  deploy: (applicationId, commit) => deployCommit.execute(applicationId, commit),
  openPreview: (applicationId, pullRequest) => openPreview.execute(applicationId, pullRequest),
  closePreview: (applicationId, number) => closePreview.execute(applicationId, number),
};

const deployables = new DrizzleDeployables(db);
const deployPush = new DeployPushHandler(deployables, deployer, tokens);
const previews = new PreviewPullRequestHandler(deployables, deployer);

export const registerWebhookRoutes = createWebhookRoutes({
  signatures: new GithubSignatures(db),
  tokens,
  github: new GithubDeliveries(deployPush, previews, followInstallations),
  deployPush,
  previews,
});
