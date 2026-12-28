import { and, asc, eq, gte } from "drizzle-orm";

import { metricSamples } from "@/db/schema/index";

import type { DB } from "@/db/index";
import type { MetricsReadModel } from "@/modules/monitoring/application/queries/metrics.read-model";
import type { MetricPoint, Resolution } from "@/modules/monitoring/domain/metrics";

export class DrizzleMetricsReadModel implements MetricsReadModel {
  constructor(private readonly db: DB) {}

  async pointsOf(serviceId: string, resolution: Resolution, since: Date): Promise<MetricPoint[]> {
    const rows = await this.db.query.metricSamples.findMany({
      where: and(
        eq(metricSamples.serviceId, serviceId),
        eq(metricSamples.resolution, resolution),
        gte(metricSamples.bucket, since),
      ),
      orderBy: [asc(metricSamples.bucket)],
    });
    return rows.map((row) => ({
      ts: row.bucket.getTime(),
      cpu: row.cpuAvg,
      cpuMax: row.cpuMax,
      mem: row.memAvg,
      memMax: row.memMax,
      memUsed: row.memUsed,
      disk: row.diskUsed,
      netRx: row.netRx,
      netTx: row.netTx,
    }));
  }
}
