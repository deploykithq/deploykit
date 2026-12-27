import { DomainError } from "@/shared/domain/errors";
import { canOperate } from "@/shared/domain/project-role";
import { toPublicInstallation } from "@/modules/github/domain/installation";

import type { Actor } from "@/shared/application/actor";
import type { ProjectAccess } from "@/shared/domain/project-access";
import type { GithubApi, Repository } from "@/modules/github/domain/github-api";
import type { Installation, PublicInstallation } from "@/modules/github/domain/installation";
import type { InstallationRepository } from "@/modules/github/domain/installation.repository";

/**
 * For picking a repository to deploy. Seeing an organization's repositories
 * takes being an operator of the project that will deploy one.
 */
export class BrowseRepositoriesHandler {
  constructor(
    private readonly access: ProjectAccess,
    private readonly found: InstallationRepository,
    private readonly api: GithubApi,
  ) {}

  async installations(actor: Actor, projectId: string): Promise<PublicInstallation[]> {
    await this.assertOperator(actor, projectId);
    return (await this.found.list()).map(toPublicInstallation);
  }

  async repositories(
    actor: Actor,
    projectId: string,
    installationId: string,
  ): Promise<{ repos: Repository[]; truncated: boolean }> {
    await this.assertOperator(actor, projectId);
    return this.api.repositoriesOf(await this.find(installationId));
  }

  async branches(
    actor: Actor,
    projectId: string,
    installationId: string,
    repoFullName: string,
  ): Promise<string[]> {
    await this.assertOperator(actor, projectId);
    return this.api.branchesOf(await this.find(installationId), repoFullName);
  }

  private async assertOperator(actor: Actor, projectId: string): Promise<void> {
    const role = await this.access.roleIn(actor.user, projectId);
    if (!role) throw new DomainError("NOT_FOUND", "Project not found");
    if (!canOperate(role)) throw new DomainError("FORBIDDEN", "Operator access is required");
  }

  private async find(id: string): Promise<Installation> {
    const installation = await this.found.findById(id);
    if (!installation) throw new DomainError("NOT_FOUND", "GitHub App installation not found");
    return installation;
  }
}
