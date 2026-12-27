import type { LiveSample, Usage } from "./metrics";
import type { RunningService } from "./running-service";

/** Port: shows a sample to whoever is looking. */
export interface MetricsFeed {
  publish(service: RunningService, sample: LiveSample, parts: ContainerUsage[]): void;
}

export interface ContainerUsage {
  name: string;
  usage: Usage;
}
