import { DomainError } from "@/shared/domain/errors";
import { hasUrl, isDeployedFrom, normalizeRepoUrl } from "@/modules/webhooks/domain/deployable";

import type { DeliveryResult, Push } from "@/modules/webhooks/domain/delivery";
import type { Deployable } from "@/modules/webhooks/domain/deployable";
import type { Deployables } from "@/modules/webhooks/domain/deployables";
import type { Deployer } from "@/modules/webhooks/domain/deployer";
import type { WebhookTokens } from "@/modules/webhooks/domain/webhook-tokens";

/** Deploys the applications of the branch that was pushed to. */
export class DeployPushHandler {
  constructor(
    private readonly deployables: Deployables,
    private readonly deployer: Deployer,
    private readonly tokens: WebhookTokens,
  ) {}

  /** For a delivery whose sender is known to be GitHub or GitLab. */
  async execute(push: Push): Promise<DeliveryResult> {
    const candidates = await this.deployables.onBranch(push.branch);
    return this.deploy(
      push,
      candidates.filter((app) => isDeployedFrom(app, push.repository)),
    );
  }

  /**
   * For any other sender, such as a CI job. It goes by URL alone, connected or
   * not: whoever has the token asks for this very deployment, so there is no
   * second delivery that could repeat it.
   */
  async executeWithToken(push: Push, token: string | undefined): Promise<DeliveryResult> {
    const isInstances = this.tokens.isInstances(token);
    const candidates = await this.deployables.onBranch(push.branch);
    const allowed = candidates
      .filter((app) => hasUrl(app, push.repository.url))
      .filter(({ webhookSecret }) =>
        webhookSecret ? this.tokens.matches(token, webhookSecret) : isInstances,
      );
    // The same answer whether or not there is such an application.
    if (allowed.length === 0 && !isInstances) {
      throw new DomainError("UNAUTHORIZED", "Invalid or missing webhook token");
    }
    return this.deploy(push, allowed);
  }

  private async deploy(
    { repository, branch, commit }: Push,
    apps: Deployable[],
  ): Promise<DeliveryResult> {
    if (apps.length === 0) {
      const url = normalizeRepoUrl(repository.url);
      return {
        triggered: false,
        message: `No applications found for ${url} (branch: ${branch})`,
      };
    }
    for (const app of apps) await this.deployer.deploy(app.id, commit);
    return {
      triggered: true,
      applicationId: apps[0]!.id,
      message: `Triggered ${apps.length} deployment(s) for branch "${branch}"`,
    };
  }
}
