import { canView, canViewSecrets } from "@/shared/domain/project-role";
import { applicationNotFound } from "@/modules/applications/application/find-application";

import type { ProjectRole } from "@/shared/domain/project-role";
import type { SecretBox } from "@/shared/domain/secret-box";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { ApplicationDetail, ApplicationReadModel } from "./application.read-model";
import type { GetApplicationQuery } from "./get-application.query";

export type ApplicationWithRole<TDetail> = Omit<TDetail, "envVars"> & {
  /** Empty for whoever may not see it. */
  envVars: Record<string, string>;
  canViewEnv: boolean;
  projectRole: ProjectRole;
};

export class GetApplicationHandler<TDetail extends ApplicationDetail> {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly views: ApplicationReadModel<TDetail, unknown, unknown>,
    private readonly secrets: SecretBox,
  ) {}

  async execute({
    actor,
    applicationId,
  }: GetApplicationQuery): Promise<ApplicationWithRole<TDetail>> {
    const detail = await this.views.findDetail(applicationId);
    const projectRole = detail ? await this.access.roleIn(actor.user, detail.projectId) : null;
    if (!detail || !canView(projectRole)) throw applicationNotFound();

    const { envVars, ...application } = detail;
    const canViewEnv = canViewSecrets(projectRole);
    return {
      ...application,
      envVars: envVars && canViewEnv ? this.secrets.openEnvironment(envVars) : {},
      canViewEnv,
      projectRole: projectRole!,
    };
  }
}
