import { isGlobalAdmin } from "../../../../shared/domain/project-role";
import { installUrlOf, toPublicApp } from "../../domain/github-app";
import { toPublicInstallation } from "../../domain/installation";

import type { Actor } from "../../../../shared/application/actor";
import type { PublicGithubApp } from "../../domain/github-app";
import type { GithubAppRepository } from "../../domain/github-app.repository";
import type { PublicInstallation } from "../../domain/installation";
import type { InstallationRepository } from "../../domain/installation.repository";

export interface GithubStatus {
  /** All that the application forms need, so all that non-admins are told. */
  configured: boolean;
  apps: (PublicGithubApp & { installUrl: string; installations: PublicInstallation[] })[];
}

export class GetGithubStatusHandler {
  constructor(
    private readonly apps: GithubAppRepository,
    private readonly installations: InstallationRepository,
  ) {}

  async execute(actor: Actor): Promise<GithubStatus> {
    const apps = await this.apps.list();
    const configured = apps.length > 0;
    if (!configured || !isGlobalAdmin(actor.user)) return { configured, apps: [] };

    const installations = await this.installations.list();
    return {
      configured,
      apps: apps.map((app) => ({
        ...toPublicApp(app),
        installUrl: installUrlOf(app),
        installations: installations
          .filter((one) => one.githubAppId === app.id)
          .map(toPublicInstallation),
      })),
    };
  }
}
