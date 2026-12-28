import { DomainError } from "@/shared/domain/errors";
import { toPublicInstallation } from "@/modules/github/domain/installation";

import type { GithubApi } from "@/modules/github/domain/github-api";
import type { GithubAppRepository } from "@/modules/github/domain/github-app.repository";
import type { PublicInstallation } from "@/modules/github/domain/installation";
import type { InstallationRepository } from "@/modules/github/domain/installation.repository";

/**
 * Records the installation GitHub just sent the browser back from.
 *
 * GitHub does not say through which App, so each is asked. A made-up number is
 * harmless: an App is only told about its own installations.
 */
export class SyncInstallationHandler {
  constructor(
    private readonly apps: GithubAppRepository,
    private readonly installations: InstallationRepository,
    private readonly api: GithubApi,
  ) {}

  async execute(installationId: number): Promise<PublicInstallation> {
    const apps = await this.apps.list();
    if (apps.length === 0) {
      throw new DomainError(
        "PRECONDITION_FAILED",
        "No GitHub App is configured. Register one in Settings first.",
      );
    }
    for (const app of apps) {
      const facts = await this.api.installationOf(app, installationId);
      if (facts) return toPublicInstallation(await this.installations.put(app.id, facts));
    }
    throw new DomainError("NOT_FOUND", "GitHub: Not Found");
  }
}
