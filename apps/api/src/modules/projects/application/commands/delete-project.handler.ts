import type { AuditLog } from "@/shared/application/audit.port";
import type { ProjectServices } from "@/modules/projects/domain/project-services";
import type { ProjectRepository } from "@/modules/projects/domain/project.repository";
import type { DeleteProjectCommand } from "./delete-project.command";

export class DeleteProjectHandler {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly services: ProjectServices,
    private readonly audit: AuditLog<"project.delete", "project">,
  ) {}

  async execute({ actor, projectId }: DeleteProjectCommand): Promise<void> {
    const project = await this.projects.findById(projectId);
    const { applications, databases, stacks, gameServers } = await this.services.find(projectId);

    // Best effort: a container that is already gone must not keep the project.
    for (const application of applications) {
      await this.services.removeApplication(application).catch(() => {});
    }
    for (const database of databases) {
      await this.services.removeDatabase(database).catch(() => {});
    }
    for (const stack of stacks) {
      await this.services.removeStack(stack).catch(() => {});
    }
    for (const { id } of gameServers) {
      await this.services.unscheduleGameBackups(id);
      await this.services.removeGameServer(id).catch(() => {});
    }

    await this.projects.delete(projectId);
    await this.audit.record(actor, {
      action: "project.delete",
      resourceType: "project",
      resourceId: projectId,
      resourceName: project?.name,
      metadata: {
        appsDeleted: applications.length,
        dbsDeleted: databases.length,
        stacksDeleted: stacks.length,
        gameServersDeleted: gameServers.length,
      },
    });
  }
}
