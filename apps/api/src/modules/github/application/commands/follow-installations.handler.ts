import type { InstallationFacts } from "@/modules/github/domain/installation";
import type { InstallationRepository } from "@/modules/github/domain/installation.repository";
import type { RepositoryCache } from "@/modules/github/domain/repository-cache";

/**
 * For the webhook: keeps installations as GitHub says they are. The caller has
 * to have checked that the App itself signed what it says.
 */
export class FollowInstallationsHandler {
  constructor(
    private readonly installations: InstallationRepository,
    private readonly cache: RepositoryCache,
  ) {}

  async changed(githubAppId: string, facts: InstallationFacts): Promise<void> {
    await this.installations.put(githubAppId, facts);
    await this.cache.forget(facts.installationId);
  }

  async removed(installationId: number): Promise<void> {
    await this.installations.deleteByNumber(installationId);
    await this.cache.forget(installationId);
  }

  async repositoriesChanged(installationId: number): Promise<void> {
    await this.cache.forget(installationId);
  }
}
