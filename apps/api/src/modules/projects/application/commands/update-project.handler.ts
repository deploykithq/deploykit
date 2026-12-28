import { requireOperator } from "@/modules/projects/application/authorization";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ProjectAccess } from "@/shared/domain/project-access";
import type { ProjectState } from "@/modules/projects/domain/project.entity";
import type { ProjectRepository } from "@/modules/projects/domain/project.repository";
import type { UpdateProjectCommand } from "./update-project.command";

export class UpdateProjectHandler {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectRepository,
    private readonly audit: AuditLog<"project.update", "project">,
  ) {}

  async execute({ actor, projectId, details }: UpdateProjectCommand): Promise<ProjectState> {
    await requireOperator(this.access, actor, projectId);

    const project = await this.projects.findById(projectId);
    if (!project) throw new Error(`Project ${projectId} does not exist`);
    project.updateDetails(details);
    await this.projects.save(project);

    await this.audit.record(actor, {
      action: "project.update",
      resourceType: "project",
      resourceId: project.id,
      resourceName: project.name,
      metadata: details,
    });
    return project.toState();
  }
}
