import type { Usage } from "./metrics";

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
   * Bytes on disk by container, volumes included, so one that two share counts
   * for both. Docker has to add them up: do not ask often.
   */
  diskUsage(): Promise<(containerId: string) => number>;
}
