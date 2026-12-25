import { isGlobalAdmin } from "../../../../shared/domain/project-role";

import type { ProjectAccess } from "../../../../shared/domain/project-access";
import type { ListProjectsQuery } from "./list-projects.query";
import type { ProjectReadModel } from "./project.read-model";

export class ListProjectsHandler<TSummary> {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectReadModel<TSummary, unknown>,
  ) {}

  /** Global admins see everything; everyone else only their member projects. */
  async execute({ actor }: ListProjectsQuery): Promise<TSummary[]> {
    if (isGlobalAdmin(actor.user)) return this.projects.listAll();
    const ids = await this.access.memberProjectIds(actor.user);
    return ids.length === 0 ? [] : this.projects.listByIds(ids);
  }
}
