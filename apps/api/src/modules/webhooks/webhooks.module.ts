/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import {
  closePreview,
  deployCommit,
  openPreview,
} from "@/modules/applications/applications.module";
import { followInstallations } from "@/modules/github/github.module";
import { DeployPushHandler } from "@/modules/webhooks/application/commands/deploy-push.handler";
import { PreviewPullRequestHandler } from "@/modules/webhooks/application/commands/preview-pull-request.handler";
import { GithubDeliveries } from "@/modules/webhooks/infrastructure/http/github-deliveries";
import {
  GithubSignatures,
  webhookTokens as tokens,
} from "@/modules/webhooks/infrastructure/http/webhook-secrets";
import { createWebhookRoutes } from "@/modules/webhooks/infrastructure/http/webhooks.routes";
import { DrizzleDeployables } from "@/modules/webhooks/infrastructure/persistence/drizzle-deployables";

import type { Deployer } from "@/modules/webhooks/domain/deployer";

export { registerJsonParser } from "@/modules/webhooks/infrastructure/http/json-parser";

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
