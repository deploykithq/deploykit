/** What a project runs. A null container means it was never deployed. */
export interface RunningServices {
  applications: { containerId: string | null }[];
  databases: { containerId: string | null }[];
  gameServers: { id: string }[];
}

/** Port: the containers and schedules a project leaves outside the database. */
export interface ProjectServices {
  find(projectId: string): Promise<RunningServices>;
  removeContainer(containerId: string): Promise<void>;
  unscheduleGameBackups(gameServerId: string): Promise<void>;
  /** Keeps its volumes and backups. */
  removeGameServer(gameServerId: string): Promise<void>;
}
