import { getInstallationById, installationCanAccessRepo } from "@/modules/github/github.api";

import type {
  GithubConnections,
  GithubInstallation,
} from "@/modules/applications/domain/github-connections";

export class GithubAppConnections implements GithubConnections {
  async findInstallation(id: string): Promise<GithubInstallation | null> {
    const installation = await getInstallationById(id);
    if (!installation) return null;
    return {
      findRepository: async (repoId) => {
        const repo = await installationCanAccessRepo(installation, repoId);
        return (
          repo && {
            installationId: installation.id,
            repoId: repo.id,
            fullName: repo.fullName,
            url: repo.htmlUrl,
            defaultBranch: repo.defaultBranch,
          }
        );
      },
    };
  }
}
