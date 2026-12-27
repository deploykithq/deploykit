import { getInstallationByGithubId } from "../../../../services/github-app";
import { installationFrom } from "../../../github/infrastructure/runtime/github-json";
import { deletesBranch, github } from "./payloads";

import type { FollowInstallationsHandler } from "../../../github/application/commands/follow-installations.handler";
import type { DeployPushHandler } from "../../application/commands/deploy-push.handler";
import type { PreviewPullRequestHandler } from "../../application/commands/preview-pull-request.handler";
import type { DeliveryResult, Push } from "../../domain/delivery";

const nothing = (message: string): DeliveryResult => ({ triggered: false, message });

/** What GitHub sends, once its signature is known to be good. */
export class GithubDeliveries {
  constructor(
    private readonly deployPush: DeployPushHandler,
    private readonly previews: PreviewPullRequestHandler,
    private readonly installations: FollowInstallationsHandler,
  ) {}

  /** `appId` is our id of the App that signed it, if one did. */
  async handle(
    event: string | undefined,
    body: any,
    appId: string | null,
  ): Promise<DeliveryResult> {
    switch (event) {
      case "push": {
        if (deletesBranch(body)) return nothing("Branch deleted — nothing to deploy");
        const push = github.push(body);
        if (!push) return nothing("Missing branch or repo URL");
        return this.deployPush.execute(await this.identify(push, body));
      }
      case "pull_request": {
        if (!github.pullRequestAction(body)) return nothing(`Ignored PR action: ${body.action}`);
        const pullRequest = github.pullRequest(body);
        if (!pullRequest) return nothing("Missing PR metadata");
        return this.previews.execute(await this.identify(pullRequest, body));
      }
      case "installation":
      case "installation_repositories":
        return this.followInstallation(event, body, appId);
      // GitHub shows the answer to whoever tests a webhook there.
      case "ping":
        return nothing("pong");
      default:
        return nothing(`Ignored event: ${event}`);
    }
  }

  /** Only what an App delivers names an installation. */
  private async identify<T extends Push>(push: T, body: any): Promise<T> {
    const number = Number(body.installation?.id);
    if (!Number.isFinite(number)) return push;
    const installation = await getInstallationByGithubId(number);
    const repoId = body.repository?.id ? Number(body.repository.id) : undefined;
    return {
      ...push,
      repository: { ...push.repository, installationId: installation?.id, repoId },
    };
  }

  private async followInstallation(
    event: string,
    body: any,
    appId: string | null,
  ): Promise<DeliveryResult> {
    if (!appId) return nothing("Installation event not signed by a GitHub App — ignored");
    const number = Number(body.installation?.id);
    if (!Number.isFinite(number)) return nothing("Missing installation id");

    if (event === "installation_repositories") {
      await this.installations.repositoriesChanged(number);
      return nothing(`Installation ${number} repositories ${body.action}`);
    }
    if (body.action === "deleted") {
      await this.installations.removed(number);
      return nothing(`Installation ${number} removed`);
    }
    await this.installations.changed(appId, installationFrom(body.installation));
    return nothing(`Installation ${number} ${body.action}`);
  }
}
