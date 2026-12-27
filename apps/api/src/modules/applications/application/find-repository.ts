import { DomainError } from "@/shared/domain/errors";

import type { ConnectedRepository } from "@/modules/applications/domain/application.entity";
import type { GithubConnections } from "@/modules/applications/domain/github-connections";

/**
 * The repository is looked up through the installation rather than taken from
 * the client: without that check, any operator could point their application
 * at a repository id belonging to another project's installation and have
 * DeployKit clone it for them.
 */
export const findRepository = async (
  github: GithubConnections,
  installationId: string,
  repoId: number,
): Promise<ConnectedRepository> => {
  const installation = await github.findInstallation(installationId);
  if (!installation) throw new DomainError("NOT_FOUND", "GitHub App installation not found");

  const repository = await installation.findRepository(repoId).catch((err: unknown) => {
    const reason = (err as Error | null)?.message || "GitHub is unreachable";
    throw new DomainError("BAD_REQUEST", `Could not verify repository access: ${reason}`);
  });
  if (!repository) {
    throw new DomainError(
      "FORBIDDEN",
      "That repository is not available to this GitHub App installation.",
    );
  }
  return repository;
};
