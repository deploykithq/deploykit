import { DomainError } from "@/shared/domain/errors";
import { canView } from "@/shared/domain/project-role";
import { resolutionFor, startOf, withLive } from "@/modules/monitoring/domain/metrics";

import type { Actor } from "@/shared/application/actor";
import type { LiveMetrics } from "@/modules/monitoring/domain/live-metrics";
import type {
  LiveSample,
  MetricPoint,
  Resolution,
  TimeRange,
} from "@/modules/monitoring/domain/metrics";
import type { ServiceAccess } from "@/modules/monitoring/domain/service-access";
import type { MetricsReadModel } from "./metrics.read-model";

export interface Timeseries {
  resolution: Resolution;
  range: TimeRange;
  points: MetricPoint[];
}

export class GetMetricsHandler {
  constructor(
    private readonly access: ServiceAccess,
    private readonly live: LiveMetrics,
    private readonly stored: MetricsReadModel,
  ) {}

  /** The last half hour, sample by sample. */
  async history(actor: Actor, serviceId: string): Promise<LiveSample[]> {
    await this.assertVisible(actor, serviceId);
    return this.live.of(serviceId);
  }

  /** Averages, for charts. */
  async timeseries(actor: Actor, serviceId: string, range: TimeRange): Promise<Timeseries> {
    await this.assertVisible(actor, serviceId);
    const resolution = resolutionFor(range);
    const points = await this.stored.pointsOf(serviceId, resolution, startOf(range));
    return {
      resolution,
      range,
      points: resolution === "1m" ? withLive(points, await this.live.of(serviceId)) : points,
    };
  }

  private async assertVisible(actor: Actor, serviceId: string): Promise<void> {
    if (!canView(await this.access.roleOn(actor.user, serviceId))) {
      throw new DomainError("NOT_FOUND", "Service not found");
    }
  }
}
