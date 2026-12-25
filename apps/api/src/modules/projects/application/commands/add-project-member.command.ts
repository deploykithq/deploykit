import type { Actor } from "../../../../shared/application/actor";
import type { ProjectRole } from "../../../../shared/domain/project-role";

export class AddProjectMemberCommand {
  constructor(
    public readonly actor: Actor,
    public readonly projectId: string,
    public readonly userId: string,
    public readonly role: ProjectRole,
  ) {}
}
