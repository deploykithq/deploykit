import type { ContainerStats } from "../../../shared/domain/container-stats";
import type { Database } from "./database.entity";

/** Port: the container of a database, on whichever server it runs. */
export interface DatabaseRuntime {
  /**
   * Creates the container and returns its id. The engine takes the password
   * only the first time it starts, so it must be the one in the row.
   */
  provision(database: Database, password: string): Promise<string>;
  start(serverId: string | null, containerId: string): Promise<void>;
  stop(serverId: string | null, containerId: string): Promise<void>;
  /** Keeps its volume. */
  remove(serverId: string | null, containerId: string): Promise<void>;
  stats(serverId: string | null, containerId: string): Promise<ContainerStats | null>;
}
