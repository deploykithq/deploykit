import { isGlobalAdmin } from "../../../../shared/domain/project-role";
import { requireAdmin } from "../authorization";

import type { ProjectAccess } from "../../../../shared/domain/project-access";
import type { DirectoryUser, UserDirectory } from "../../domain/user-directory";
import type { ListAvailableUsersQuery } from "./list-available-users.query";
import type { ProjectMemberReadModel } from "./project-member.read-model";

export class ListAvailableUsersHandler {
  constructor(
    private readonly access: ProjectAccess,
    private readonly members: ProjectMemberReadModel,
    private readonly users: UserDirectory,
  ) {}

  async execute({ actor, projectId }: ListAvailableUsersQuery): Promise<DirectoryUser[]> {
    await requireAdmin(this.access, actor, projectId, "Admin access required");
    const memberIds = new Set((await this.members.list(projectId)).map((m) => m.userId));
    return (await this.users.list()).filter((u) => !isGlobalAdmin(u) && !memberIds.has(u.id));
  }
}
