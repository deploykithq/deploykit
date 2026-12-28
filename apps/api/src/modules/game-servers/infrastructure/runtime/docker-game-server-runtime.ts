import { getDockerForServer } from "@/shared/infrastructure/docker/docker-for-server";
import {
  assertLocal,
  assertNameIsOurs,
  gameContainerName,
  provisionInBackground,
  provisionGameContainer,
  recreateGameServer,
  removeGameServer,
  restartGameServer,
  setGameServerStatus,
  startGameServer,
  stopContainerGracefully,
  stopGameServer,
} from "@/modules/game-servers/infrastructure/containers/game-server";
import { isRunning } from "@/modules/game-servers/infrastructure/containers/game-console";
import { toRow } from "@/modules/game-servers/infrastructure/persistence/game-server.mapper";

import type { ContainerStats } from "@/shared/domain/container-stats";
import type { GameServer } from "@/modules/game-servers/domain/game-server.entity";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";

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

  rebuild(
    before: GameServer,
    after: GameServer,
    mods?: "current mods",
  ): Promise<{ restarted: boolean }> {
    return recreateGameServer(toRow(before), toRow(after), mods ? "current" : "applied");
  }

  async build(server: GameServer): Promise<void> {
    await provisionGameContainer(toRow(server));
  }

  halt(server: GameServer): Promise<void> {
    return stopContainerGracefully(toRow(server));
  }

  async isRunning(server: GameServer): Promise<boolean> {
    const { containerId } = server.toState();
    return containerId !== null && isRunning(containerId);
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
    ...[server, status, message]: Parameters<GameServerRuntime["setStatus"]>
  ): Promise<void> {
    return setGameServerStatus(server.id, status, message ? { statusMessage: message } : {});
  }
}
