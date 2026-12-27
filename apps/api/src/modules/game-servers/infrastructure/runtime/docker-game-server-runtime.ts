import { getDockerForServer } from "../../../../services/docker-factory";
import {
  assertLocal,
  assertNameIsOurs,
  gameContainerName,
  provisionInBackground,
  recreateGameServer,
  removeGameServer,
  restartGameServer,
  setGameServerStatus,
  startGameServer,
  stopGameServer,
} from "../../../../services/game-server";
import { toRow } from "../persistence/game-server.mapper";

import type { ContainerStats } from "../../../../shared/domain/container-stats";
import type { GameServer } from "../../domain/game-server.entity";
import type { GameServerRuntime } from "../../domain/game-server-runtime";

/** The containers themselves are handled in `services/`, which the worker shares. */
export class DockerGameServerRuntime implements GameServerRuntime {
  assertSupported(serverId: string | null): Promise<void> {
    return assertLocal(serverId);
  }

  /** No server has this name yet, so any container with it is someone else's. */
  assertNameIsFree(name: string): Promise<void> {
    return assertNameIsOurs(gameContainerName(name), "");
  }

  provision(server: GameServer): void {
    provisionInBackground(toRow(server));
  }

  start(server: GameServer): Promise<{ provisioned: boolean }> {
    return startGameServer(toRow(server));
  }

  stop(server: GameServer): Promise<void> {
    return stopGameServer(toRow(server));
  }

  restart(server: GameServer): Promise<void> {
    return restartGameServer(toRow(server));
  }

  rebuild(before: GameServer, after: GameServer): Promise<{ restarted: boolean }> {
    return recreateGameServer(toRow(before), toRow(after));
  }

  remove(server: GameServer, deleteData: boolean): Promise<void> {
    return removeGameServer(toRow(server), deleteData);
  }

  async statsOf(server: GameServer): Promise<ContainerStats | null> {
    const { containerId } = server.toState();
    if (!containerId) return null;
    try {
      const { docker } = await getDockerForServer(null);
      return await docker.getStats(containerId);
    } catch {
      return null;
    }
  }

  setStatus(
    server: GameServer,
    status: "provisioning" | "restoring" | "regenerating",
  ): Promise<void> {
    return setGameServerStatus(server.id, status);
  }
}
