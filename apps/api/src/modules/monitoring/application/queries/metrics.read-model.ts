import type { MetricPoint, Resolution } from "../../domain/metrics";

/** Port: the averages that are kept. */
export interface MetricsReadModel {
  /** Oldest first. */
  pointsOf(serviceId: string, resolution: Resolution, since: Date): Promise<MetricPoint[]>;
}
