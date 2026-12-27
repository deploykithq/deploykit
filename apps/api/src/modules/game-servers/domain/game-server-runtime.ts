import type { ContainerStats } from "../../../shared/domain/container-stats";
import type { GameServer } from "./game-server.entity";

/**
 * Port: the server's container.
 *
 * It writes the status itself, as it goes: building a container outlives the
 * request that asked for it. Do not save a server after handing it over.
 */
export interface GameServerRuntime {
  /** Refuses a machine other than the one DeployKit runs on. */
  assertSupported(serverId: string | null): Promise<void>;
  /** Refuses with CONFLICT the name of a container that is someone else's. */
  assertNameIsFree(name: string): Promise<void>;
  /** Returns at once: pulling a game's image can take minutes. */
  provision(server: GameServer): void;
  /** Provisions it if it has no container. */
  start(server: GameServer): Promise<{ provisioned: boolean }>;
  stop(server: GameServer): Promise<void>;
  restart(server: GameServer): Promise<void>;
  /**
   * Rebuilds the container of `before` as `after`; a stopped one stays
   * stopped. Stopping it may take the settings it still runs with.
   */
  rebuild(
    before: GameServer,
    after: GameServer,
    /** Else it keeps those it was built with: changing them may take a safety backup. */
    mods?: "current mods",
  ): Promise<{ restarted: boolean }>;
  /** Builds and starts it, and waits for that. */
  build(server: GameServer): Promise<void>;
  /** Stops it as `stop` does, leaving its status alone. */
  halt(server: GameServer): Promise<void>;
  isRunning(server: GameServer): Promise<boolean>;
  /** With its volumes and backups only if `deleteData`. */
  remove(server: GameServer, deleteData: boolean): Promise<void>;
  /** Null if there is nothing to measure. */
  statsOf(server: GameServer): Promise<ContainerStats | null>;
  setStatus(
    server: GameServer,
    status:
      "idle" | "provisioning" | "running" | "stopped" | "restoring" | "regenerating" | "error",
    message?: string,
  ): Promise<void>;
}
