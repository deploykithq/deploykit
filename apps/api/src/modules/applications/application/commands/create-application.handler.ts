import { assertCanOperate } from "@/shared/domain/project-role";
import { Application } from "@/modules/applications/domain/application.entity";
import { findRepository } from "@/modules/applications/application/find-repository";

import type { AuditLog } from "@/shared/application/audit.port";
import type { SecretBox } from "@/shared/domain/secret-box";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { PublicApplication } from "@/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { GithubConnections } from "@/modules/applications/domain/github-connections";
import type { CreateApplicationCommand } from "./create-application.command";

export class CreateApplicationHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly secrets: SecretBox,
    private readonly github: GithubConnections,
    private readonly audit: AuditLog<"application.create", "application">,
  ) {}

  async execute({ actor, input }: CreateApplicationCommand): Promise<PublicApplication> {
    assertCanOperate(await this.access.roleIn(actor.user, input.projectId));

    const { sourceToken, githubInstallationId, githubRepoId, ...rest } = input;
    const application = Application.create(rest);
    if (githubInstallationId && githubRepoId) {
      const repository = await findRepository(this.github, githubInstallationId, githubRepoId);
      application.connectRepository(repository);
      application.followDefaultBranch(repository);
    } else if (sourceToken) {
      application.replaceSourceToken(this.secrets.seal(sourceToken));
    }
    await this.applications.save(application);

    const created = application.toPublic();
    await this.audit.record(actor, {
      action: "application.create",
      resourceType: "application",
      resourceId: application.id,
      resourceName: application.name,
      metadata: {
        projectId: created.projectId,
        sourceType: created.sourceType,
        buildType: created.buildType,
      },
    });
    return created;
  }
}
