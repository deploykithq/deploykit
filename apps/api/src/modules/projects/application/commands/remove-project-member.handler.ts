import { DomainError } from "@/shared/domain/errors";
import { requireAdmin } from "@/modules/projects/application/authorization";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ProjectAccess } from "@/shared/domain/project-access";
import type { ProjectMemberRepository } from "@/modules/projects/domain/project-member.repository";
import type { UserDirectory } from "@/modules/projects/domain/user-directory";
import type { RemoveProjectMemberCommand } from "./remove-project-member.command";

export class RemoveProjectMemberHandler {
  constructor(
    private readonly access: ProjectAccess,
    private readonly members: ProjectMemberRepository,
    private readonly users: UserDirectory,
    private readonly audit: AuditLog<"project_member.remove", "project">,
  ) {}

  async execute({ actor, memberId }: RemoveProjectMemberCommand): Promise<void> {
    const member = await this.members.findById(memberId);
    if (!member) throw new DomainError("NOT_FOUND", "Member not found");
    await requireAdmin(this.access, actor, member.projectId);

    const user = await this.users.findById(member.userId);
    await this.members.delete(memberId);

    await this.audit.record(actor, {
      action: "project_member.remove",
      resourceType: "project",
      resourceId: member.projectId,
      metadata: { userId: member.userId, email: user?.email, role: member.role },
    });
  }
}
