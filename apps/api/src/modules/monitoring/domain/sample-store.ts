import type { LiveSample } from "./metrics";

/** Port: the samples not yet in the history, and what goes with them. */
export interface SampleStore {
  /** Adds it to the last half hour, and to what the history is waiting for. */
  add(serviceId: string, sample: LiveSample): Promise<void>;
  /** Takes what the history is waiting for: nobody gets it twice. */
  takePending(serviceId: string): Promise<LiveSample[]>;
  /** As last measured; zero if it never was. */
  diskOf(serviceIds: string[]): Promise<Map<string, number>>;
  saveDisk(bytes: Map<string, number>): Promise<void>;
}
