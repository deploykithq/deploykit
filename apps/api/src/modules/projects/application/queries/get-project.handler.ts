import { DomainError } from "../../../../shared/domain/errors";
import { canView } from "../../../../shared/domain/project-role";

import type { ProjectAccess } from "../../../../shared/domain/project-access";
import type { GetProjectQuery } from "./get-project.query";
import type { ProjectReadModel } from "./project.read-model";

export class GetProjectHandler<TDetail> {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectReadModel<unknown, TDetail>,
  ) {}

  async execute({ actor, projectId }: GetProjectQuery): Promise<TDetail> {
    const role = await this.access.roleIn(actor.user, projectId);
    // NOT_FOUND (not FORBIDDEN) so non-members can't probe which ids exist
    const project = canView(role) ? await this.projects.findDetail(projectId) : null;
    if (!project) throw new DomainError("NOT_FOUND", "Project not found");
    return project;
  }
}
