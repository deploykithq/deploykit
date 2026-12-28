import type { MinuteSummary } from "./metrics";
import type { RunningService } from "./running-service";

/** Port: metrics kept for months. */
export interface MetricHistory {
  /** Late samples are added to the minute that is already there. */
  add(service: RunningService, summary: MinuteSummary): Promise<void>;
  /** Turns old minutes into hours, and forgets old hours. */
  compact(): Promise<void>;
}
