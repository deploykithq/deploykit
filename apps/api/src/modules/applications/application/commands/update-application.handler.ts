import { assertCanOperate } from "@/shared/domain/project-role";
import { findExisting } from "@/modules/applications/application/find-application";
import { findRepository } from "@/modules/applications/application/find-repository";

import type { AuditLog } from "@/shared/application/audit.port";
import type { SecretBox } from "@/shared/domain/secret-box";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { PublicApplication } from "@/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { GithubConnections } from "@/modules/applications/domain/github-connections";
import type { UpdateApplicationCommand } from "./update-application.command";

export class UpdateApplicationHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly secrets: SecretBox,
    private readonly github: GithubConnections,
    private readonly audit: AuditLog<"application.update", "application">,
  ) {}

  async execute({
    actor,
    applicationId,
    input,
  }: UpdateApplicationCommand): Promise<PublicApplication> {
    assertCanOperate(await this.access.roleOn(actor.user, applicationId));

    const { sourceToken, webhookSecret, githubInstallationId, githubRepoId, ...settings } = input;
    const application = await findExisting(this.applications, applicationId);
    const connecting = githubInstallationId && githubRepoId;

    application.updateSettings(settings);
    if (connecting) {
      application.connectRepository(
        await findRepository(this.github, githubInstallationId, githubRepoId),
      );
    } else {
      if (githubInstallationId === null || githubRepoId === null) {
        application.disconnectRepository();
      }
      if (sourceToken !== undefined) application.replaceSourceToken(this.seal(sourceToken));
    }
    if (webhookSecret !== undefined) application.replaceWebhookSecret(this.seal(webhookSecret));
    await this.applications.save(application);

    // The audit log leaves out secrets, commands and mounts.
    const { rootDirectory: _r, startCommand: _s, volumes: _v, ...logged } = settings;
    await this.audit.record(actor, {
      action: "application.update",
      resourceType: "application",
      resourceId: application.id,
      resourceName: application.name,
      metadata: { ...logged, hasNewToken: sourceToken !== undefined },
    });
    return application.toPublic();
  }

  private seal(secret: string | null): string | null {
    return secret ? this.secrets.seal(secret) : null;
  }
}
