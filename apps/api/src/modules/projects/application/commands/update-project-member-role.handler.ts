import { DomainError } from "@/shared/domain/errors";
import { requireAdmin } from "@/modules/projects/application/authorization";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ProjectAccess } from "@/shared/domain/project-access";
import type { ProjectMemberState } from "@/modules/projects/domain/project-member.entity";
import type { ProjectMemberRepository } from "@/modules/projects/domain/project-member.repository";
import type { UserDirectory } from "@/modules/projects/domain/user-directory";
import type { UpdateProjectMemberRoleCommand } from "./update-project-member-role.command";

export class UpdateProjectMemberRoleHandler {
  constructor(
    private readonly access: ProjectAccess,
    private readonly members: ProjectMemberRepository,
    private readonly users: UserDirectory,
    private readonly audit: AuditLog<"project_member.update", "project">,
  ) {}

  async execute(command: UpdateProjectMemberRoleCommand): Promise<ProjectMemberState> {
    const { actor, memberId, role } = command;
    const member = await this.members.findById(memberId);
    if (!member) throw new DomainError("NOT_FOUND", "Member not found");
    await requireAdmin(this.access, actor, member.projectId);

    const user = await this.users.findById(member.userId);
    const oldRole = member.role;
    member.changeRole(role);
    await this.members.save(member);

    await this.audit.record(actor, {
      action: "project_member.update",
      resourceType: "project",
      resourceId: member.projectId,
      metadata: { userId: member.userId, email: user?.email, oldRole, newRole: role },
    });
    return member.toState();
  }
}
