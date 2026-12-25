import { DomainError } from "../../../../shared/domain/errors";
import { canView } from "../../../../shared/domain/project-role";

import type { ProjectAccess } from "../../../../shared/domain/project-access";
import type { ListProjectMembersQuery } from "./list-project-members.query";
import type { ProjectMemberReadModel, ProjectMemberView } from "./project-member.read-model";

export class ListProjectMembersHandler {
  constructor(
    private readonly access: ProjectAccess,
    private readonly members: ProjectMemberReadModel,
  ) {}

  async execute({ actor, projectId }: ListProjectMembersQuery): Promise<ProjectMemberView[]> {
    if (!canView(await this.access.roleIn(actor.user, projectId))) {
      throw new DomainError("FORBIDDEN", "You are not a member of this project");
    }
    return this.members.list(projectId);
  }
}
