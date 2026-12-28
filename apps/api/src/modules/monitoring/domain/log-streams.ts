import type { ServiceType } from "./running-service";

/** Port: what containers print, shown as it comes and kept to be searched. */
export interface LogStreams {
  /** Does nothing if it already is. */
  follow(containerId: string, service: { id: string; type: ServiceType }): Promise<void>;
  followed(): string[];
  stop(containerId: string): void;
}
