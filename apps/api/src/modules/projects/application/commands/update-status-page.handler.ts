import { DomainError } from "@/shared/domain/errors";
import { requireOperator } from "@/modules/projects/application/authorization";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ProjectAccess } from "@/shared/domain/project-access";
import type { ProjectState } from "@/modules/projects/domain/project.entity";
import type { ProjectRepository } from "@/modules/projects/domain/project.repository";
import type { UpdateStatusPageCommand } from "./update-status-page.command";

export class UpdateStatusPageHandler {
  constructor(
    private readonly access: ProjectAccess,
    private readonly projects: ProjectRepository,
    private readonly audit: AuditLog<"project.update_status_page", "project">,
  ) {}

  async execute({ actor, projectId, page }: UpdateStatusPageCommand): Promise<ProjectState> {
    await requireOperator(this.access, actor, projectId);

    const project = await this.projects.findById(projectId);
    if (!project) throw new Error(`Project ${projectId} does not exist`);
    project.configureStatusPage(page);
    if (page.slug) await this.assertSlugIsFree(page.slug, projectId);
    await this.projects.save(project);

    await this.audit.record(actor, {
      action: "project.update_status_page",
      resourceType: "project",
      resourceId: project.id,
      resourceName: project.name,
      metadata: { enabled: page.enabled, slug: page.slug },
    });
    return project.toState();
  }

  /** A friendly error before the unique index would refuse it. */
  private async assertSlugIsFree(slug: string, projectId: string): Promise<void> {
    const owner = await this.projects.findByStatusPageSlug(slug);
    if (owner && owner.id !== projectId) {
      throw new DomainError("CONFLICT", "That status page slug is already in use");
    }
  }
}
