export type ServiceType = "application" | "database" | "compose" | "game_server";

export interface RunningService {
  id: string;
  name: string;
  type: ServiceType;
  /** Null for a stack, which has several, and for one that was never deployed. */
  containerId: string | null;
}

/** Port: what is supposed to be running now, of every kind. */
export interface RunningServices {
  list(): Promise<RunningService[]>;
}
