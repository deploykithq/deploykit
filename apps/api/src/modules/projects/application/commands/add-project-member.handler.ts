import { DomainError } from "@/shared/domain/errors";
import { ProjectMember } from "@/modules/projects/domain/project-member.entity";
import { requireAdmin } from "@/modules/projects/application/authorization";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ProjectAccess } from "@/shared/domain/project-access";
import type { ProjectMemberState } from "@/modules/projects/domain/project-member.entity";
import type { ProjectMemberRepository } from "@/modules/projects/domain/project-member.repository";
import type { UserDirectory } from "@/modules/projects/domain/user-directory";
import type { AddProjectMemberCommand } from "./add-project-member.command";

export class AddProjectMemberHandler {
  constructor(
    private readonly access: ProjectAccess,
    private readonly members: ProjectMemberRepository,
    private readonly users: UserDirectory,
    private readonly audit: AuditLog<"project_member.add", "project">,
  ) {}

  async execute(command: AddProjectMemberCommand): Promise<ProjectMemberState> {
    const { actor, projectId, userId, role } = command;
    await requireAdmin(this.access, actor, projectId);

    const user = await this.users.findById(userId);
    if (!user) throw new DomainError("NOT_FOUND", "User not found");
    const member = ProjectMember.create(projectId, user, role);
    if (await this.members.findByUser(projectId, userId)) {
      throw new DomainError(
        "CONFLICT",
        "User is already a member of this project. Use update to change their role.",
      );
    }
    await this.members.save(member);

    await this.audit.record(actor, {
      action: "project_member.add",
      resourceType: "project",
      resourceId: projectId,
      metadata: { userId, email: user.email, role },
    });
    return member.toState();
  }
}
