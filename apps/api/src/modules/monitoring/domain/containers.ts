import type { Usage } from "./metrics";
import type { RunningService } from "./running-service";

export interface Container {
  id: string;
  name: string;
}

/** Port: the containers of this server. Those of a remote one are not seen. */
export interface Containers {
  /** The running ones of a stack. */
  runningOf(stackId: string): Promise<Container[]>;
  /** Null if it is not running. */
  usageOf(containerId: string): Promise<Usage | null>;
  /**
   * Bytes on disk of each service: all its containers and their volumes. Docker
   * has to add them up: do not ask often.
   */
  diskOf(services: RunningService[]): Promise<Map<string, number>>;
}
