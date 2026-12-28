import { isDeployedFrom } from "@/modules/webhooks/domain/deployable";

import type { DeliveryResult, PullRequest } from "@/modules/webhooks/domain/delivery";
import type { Deployables } from "@/modules/webhooks/domain/deployables";
import type { Deployer } from "@/modules/webhooks/domain/deployer";

/** Keeps a preview of each open pull request, for the applications that want them. */
export class PreviewPullRequestHandler {
  constructor(
    private readonly deployables: Deployables,
    private readonly deployer: Deployer,
  ) {}

  async execute(pullRequest: PullRequest): Promise<DeliveryResult> {
    const { repository, number, branch, commit, closed, label } = pullRequest;
    const candidates = await this.deployables.withPreviews();
    const apps = candidates.filter((app) => isDeployedFrom(app, repository));
    if (apps.length === 0) {
      return { triggered: false, message: "No apps with previews enabled for this repo" };
    }
    if (closed) {
      for (const app of apps) await this.deployer.closePreview(app.id, number);
      return { triggered: false, message: `Cleaned up previews for ${label}` };
    }
    for (const app of apps) await this.deployer.openPreview(app.id, { number, branch, commit });
    return { triggered: true, message: `Preview deploy triggered for ${label} (${branch})` };
  }
}
