import { assertCanOperate } from "@/shared/domain/project-role";
import { findExisting } from "@/modules/applications/application/find-application";

import type { AuditLog } from "@/shared/application/audit.port";
import type { SecretBox } from "@/shared/domain/secret-box";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { PublicApplication } from "@/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { UpdateEnvironmentCommand } from "./update-environment.command";

export class UpdateEnvironmentHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly secrets: SecretBox,
    private readonly audit: AuditLog<"application.update_env", "application">,
  ) {}

  async execute({
    actor,
    applicationId,
    variables,
  }: UpdateEnvironmentCommand): Promise<PublicApplication> {
    assertCanOperate(await this.access.roleOn(actor.user, applicationId));

    const application = await findExisting(this.applications, applicationId);
    application.replaceEnvironment(this.secrets.sealEnvironment(variables));
    await this.applications.save(application);

    await this.audit.record(actor, {
      action: "application.update_env",
      resourceType: "application",
      resourceId: application.id,
      resourceName: application.name,
      metadata: { keys: Object.keys(variables) },
    });
    return application.toPublic();
  }
}
