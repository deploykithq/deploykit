/** A null server is the local one. */
export interface ApplicationRef {
  id: string;
  serverId: string | null;
}

export interface DatabaseRef {
  /** Null if it was never deployed. */
  containerId: string | null;
  serverId: string | null;
}

export interface StackRef {
  id: string;
  name: string;
  serverId: string | null;
}

/** Everything a project runs. */
export interface RunningServices {
  applications: ApplicationRef[];
  databases: DatabaseRef[];
  stacks: StackRef[];
  gameServers: { id: string }[];
}

/**
 * Port: the containers and schedules a project leaves outside the database.
 * Removing a service keeps its volumes and backups.
 */
export interface ProjectServices {
  find(projectId: string): Promise<RunningServices>;
  /** Every replica, and the maintenance page if there is one. */
  removeApplication(application: ApplicationRef): Promise<void>;
  removeDatabase(database: DatabaseRef): Promise<void>;
  removeStack(stack: StackRef): Promise<void>;
  unscheduleGameBackups(gameServerId: string): Promise<void>;
  removeGameServer(gameServerId: string): Promise<void>;
}
