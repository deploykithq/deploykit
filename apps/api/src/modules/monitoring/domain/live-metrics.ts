import type { LiveSample } from "./metrics";

/** Port: the samples of the last half hour, oldest first. */
export interface LiveMetrics {
  of(serviceId: string): Promise<LiveSample[]>;
}
