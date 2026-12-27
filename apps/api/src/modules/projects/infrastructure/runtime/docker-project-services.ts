import { eq } from "drizzle-orm";

import { applications, composeServices, databases, gameServers } from "../../../../db/schema/index";
import { removeGameBackupSchedule } from "../../../../lib/task-scheduler";
import { getDockerForServer } from "../../../../shared/infrastructure/docker/docker-for-server";
import { getComposeRunnerForServer } from "../../../../shared/infrastructure/compose/compose-for-server";
import { removeGameServer } from "../../../game-servers/game-servers.api";
import { disableMaintenance } from "../../../applications/applications.api";

import type { DB } from "../../../../db/index";
import type {
  ApplicationRef,
  DatabaseRef,
  ProjectServices,
  RunningServices,
  StackRef,
} from "../../domain/project-services";

export class DockerProjectServices implements ProjectServices {
  constructor(private readonly db: DB) {}

  async find(projectId: string): Promise<RunningServices> {
    return {
      applications: await this.db.query.applications.findMany({
        where: eq(applications.projectId, projectId),
        columns: { id: true, serverId: true },
      }),
      databases: await this.db.query.databases.findMany({
        where: eq(databases.projectId, projectId),
        columns: { containerId: true, serverId: true },
      }),
      stacks: await this.db.query.composeServices.findMany({
        where: eq(composeServices.projectId, projectId),
        columns: { id: true, name: true, serverId: true },
      }),
      gameServers: await this.db.query.gameServers.findMany({
        where: eq(gameServers.projectId, projectId),
        columns: { id: true },
      }),
    };
  }

  async removeApplication({ id, serverId }: ApplicationRef): Promise<void> {
    const { docker } = await getDockerForServer(serverId);
    try {
      await docker.removeServiceContainers(id);
    } finally {
      // Not a replica (no deploykit.service label), so removed on its own
      await disableMaintenance({ id, serverId });
    }
  }

  async removeDatabase({ containerId, serverId }: DatabaseRef): Promise<void> {
    if (!containerId) return;
    const { docker } = await getDockerForServer(serverId);
    await docker.stopAndRemove(containerId);
  }

  async removeStack({ id, name, serverId }: StackRef): Promise<void> {
    const { runner } = await getComposeRunnerForServer(serverId);
    // The stack's directory stays with its volumes: relative binds live in it.
    await runner.down({ stackId: id, stackName: name });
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
