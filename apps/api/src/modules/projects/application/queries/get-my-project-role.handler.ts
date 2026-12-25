import type { ProjectAccess } from "../../../../shared/domain/project-access";
import type { ProjectRole } from "../../../../shared/domain/project-role";
import type { GetMyProjectRoleQuery } from "./get-my-project-role.query";

export class GetMyProjectRoleHandler {
  constructor(private readonly access: ProjectAccess) {}

  async execute({ actor, projectId }: GetMyProjectRoleQuery): Promise<ProjectRole | null> {
    return this.access.roleIn(actor.user, projectId);
  }
}
