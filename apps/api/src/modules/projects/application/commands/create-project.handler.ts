import { isGlobalAdmin } from "@/shared/domain/project-role";
import { ProjectMember } from "@/modules/projects/domain/project-member.entity";
import { Project } from "@/modules/projects/domain/project.entity";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ProjectMemberRepository } from "@/modules/projects/domain/project-member.repository";
import type { ProjectState } from "@/modules/projects/domain/project.entity";
import type { ProjectRepository } from "@/modules/projects/domain/project.repository";
import type { CreateProjectCommand } from "./create-project.command";

export class CreateProjectHandler {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly members: ProjectMemberRepository,
    private readonly audit: AuditLog<"project.create", "project">,
  ) {}

  async execute({ actor, name, description }: CreateProjectCommand): Promise<ProjectState> {
    const project = Project.create(name, description);
    await this.projects.save(project);

    // Membership is required for access, so make the creator a project admin
    // (global admins already have implicit access everywhere)
    if (!isGlobalAdmin(actor.user)) {
      await this.members.save(ProjectMember.create(project.id, actor.user, "admin"));
    }

    await this.audit.record(actor, {
      action: "project.create",
      resourceType: "project",
      resourceId: project.id,
      resourceName: project.name,
    });
    return project.toState();
  }
}
