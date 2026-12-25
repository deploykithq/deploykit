import { DomainError } from "../../../../shared/domain/errors";
import { canView, isGlobalAdmin } from "../../../../shared/domain/project-role";

import type { StackAccess } from "../../domain/stack-access";
import type { ListStacksQuery } from "./list-stacks.query";
import type { StackDetail, StackReadModel } from "./stack.read-model";

/** Of one project, or of every project the caller can see. */
export class ListStacksHandler<TSummary> {
  constructor(
    private readonly access: StackAccess,
    private readonly views: StackReadModel<TSummary, StackDetail, unknown>,
  ) {}

  async execute({ actor, projectId }: ListStacksQuery): Promise<TSummary[]> {
    if (projectId !== undefined) {
      if (!canView(await this.access.roleIn(actor.user, projectId))) {
        throw new DomainError("NOT_FOUND", "Project not found");
      }
      return this.views.listByProjects([projectId]);
    }
    if (isGlobalAdmin(actor.user)) return this.views.listAll();
    const ids = await this.access.memberProjectIds(actor.user);
    return ids.length === 0 ? [] : this.views.listByProjects(ids);
  }
}
