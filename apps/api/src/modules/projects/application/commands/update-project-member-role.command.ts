import type { Actor } from "../../../../shared/application/actor";
import type { ProjectRole } from "../../../../shared/domain/project-role";

export class UpdateProjectMemberRoleCommand {
  constructor(
    public readonly actor: Actor,
    public readonly memberId: string,
    public readonly role: ProjectRole,
  ) {}
}
