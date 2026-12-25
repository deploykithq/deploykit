import { canView } from "../../../../shared/domain/project-role";
import { applicationNotFound } from "../find-application";

import type { ApplicationAccess } from "../../domain/application-access";
import type { ApplicationDetail, ApplicationReadModel } from "./application.read-model";
import type { ListDeploymentsQuery } from "./list-deployments.query";

const SHOWN = 20;

export class ListDeploymentsHandler<TDeployment> {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly views: ApplicationReadModel<ApplicationDetail, TDeployment, unknown>,
  ) {}

  async execute({ actor, applicationId }: ListDeploymentsQuery): Promise<TDeployment[]> {
    const role = await this.access.roleOn(actor.user, applicationId);
    if (!canView(role)) throw applicationNotFound();
    return this.views.listDeployments(applicationId, SHOWN);
  }
}
