import { DomainError } from "@/shared/domain/errors";
import { findApp } from "@/modules/github/application/find-app";

import type { GithubAppRepository } from "@/modules/github/domain/github-app.repository";
import type { GithubAudit } from "@/modules/github/application/github-audit";
import type { DisconnectAppCommand } from "./disconnect-app.command";

export class DisconnectAppHandler {
  constructor(
    private readonly apps: GithubAppRepository,
    private readonly audit: GithubAudit,
  ) {}

  async execute({
    actor,
    appId,
    confirmed,
  }: DisconnectAppCommand): Promise<{ affectedApplications: number }> {
    const app = await findApp(this.apps, appId);
    const affectedApplications = await this.apps.countApplications(app.id);
    if (affectedApplications > 0 && !confirmed) {
      throw new DomainError(
        "CONFLICT",
        `${affectedApplications} application(s) deploy through this App. ` +
          "Disconnecting leaves them without credentials until you set an " +
          "access token or reconnect. Confirm to continue.",
      );
    }
    await this.apps.delete(app.id);
    await this.audit.record(actor, {
      action: "github_app.delete",
      resourceType: "github_app",
      resourceId: app.id,
      resourceName: app.name,
      metadata: { affectedApplications },
    });
    return { affectedApplications };
  }
}
