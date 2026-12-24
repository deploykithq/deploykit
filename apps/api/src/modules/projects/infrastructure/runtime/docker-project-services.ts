import { eq } from "drizzle-orm";

import { applications, databases, gameServers } from "../../../../db/schema/index";
import { removeGameBackupSchedule } from "../../../../lib/task-scheduler";
import { DockerService } from "../../../../services/docker";
import { removeGameServer } from "../../../../services/game-server";

import type { DB } from "../../../../db/index";
import type { ProjectServices, RunningServices } from "../../domain/project-services";

export class DockerProjectServices implements ProjectServices {
  constructor(
    private readonly db: DB,
    private readonly docker = new DockerService(),
  ) {}

  async find(projectId: string): Promise<RunningServices> {
    const columns = { containerId: true } as const;
    return {
      applications: await this.db.query.applications.findMany({
        where: eq(applications.projectId, projectId),
        columns,
      }),
      databases: await this.db.query.databases.findMany({
        where: eq(databases.projectId, projectId),
        columns,
      }),
      gameServers: await this.db.query.gameServers.findMany({
        where: eq(gameServers.projectId, projectId),
        columns: { id: true },
      }),
    };
  }

  async removeContainer(containerId: string): Promise<void> {
    await this.docker.stopAndRemove(containerId);
  }

  async unscheduleGameBackups(gameServerId: string): Promise<void> {
    await removeGameBackupSchedule(gameServerId);
  }

  async removeGameServer(gameServerId: string): Promise<void> {
    const row = await this.db.query.gameServers.findFirst({
      where: eq(gameServers.id, gameServerId),
    });
    if (row) await removeGameServer(row, false);
  }
}
