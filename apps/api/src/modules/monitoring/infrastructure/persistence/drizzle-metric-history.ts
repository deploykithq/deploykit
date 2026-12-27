import { sql } from "drizzle-orm";

import { metricSamples as stored } from "@/db/schema/index";

import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { DB } from "@/db/index";
import type { MetricHistory } from "@/modules/monitoring/domain/metric-history";
import type { MinuteSummary } from "@/modules/monitoring/domain/metrics";
import type { RunningService } from "@/modules/monitoring/domain/running-service";

/**
 * The row that was already there, and `excluded`, the one that was to be added.
 * Never two parameters instead: PostgreSQL cannot tell the type of `$1 * $2`,
 * and refuses the whole insert, conflict or not.
 */
const added = (column: AnyPgColumn) => sql`excluded.${sql.identifier(column.name)}`;
const average = (column: AnyPgColumn) =>
  sql`(${column} * ${stored.samples} + ${added(column)} * ${added(stored.samples)}) / (${stored.samples} + ${added(stored.samples)})`;
const highest = (column: AnyPgColumn) => sql`greatest(${column}, ${added(column)})`;

export class DrizzleMetricHistory implements MetricHistory {
  constructor(
    private readonly db: DB,
    private readonly keep: { minutesForHours: number; hoursForDays: number },
  ) {}

  async add({ id, type }: RunningService, summary: MinuteSummary): Promise<void> {
    await this.db
      .insert(stored)
      .values({ ...summary, serviceId: id, serviceType: type, resolution: "1m" })
      .onConflictDoUpdate({
        target: [stored.serviceId, stored.resolution, stored.bucket],
        set: {
          cpuAvg: average(stored.cpuAvg),
          cpuMax: highest(stored.cpuMax),
          memAvg: average(stored.memAvg),
          memMax: highest(stored.memMax),
          memUsed: average(stored.memUsed),
          diskUsed: average(stored.diskUsed),
          netRx: highest(stored.netRx),
          netTx: highest(stored.netTx),
          samples: sql`${stored.samples} + ${added(stored.samples)}`,
        },
      });
  }

  /** Whole hours only: the minutes left out of an hour that is already there are lost. */
  async compact(): Promise<void> {
    const { minutesForHours, hoursForDays } = this.keep;
    const isOldMinute = sql`resolution = '1m'
      AND bucket < date_trunc('hour', now() - make_interval(hours => ${minutesForHours}))`;
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`
        INSERT INTO metric_samples
          (service_id, service_type, resolution, bucket,
           cpu_avg, cpu_max, mem_avg, mem_max, mem_used, disk_used, net_rx, net_tx, samples)
        SELECT service_id, service_type, '1h', date_trunc('hour', bucket),
               avg(cpu_avg), max(cpu_max), avg(mem_avg), max(mem_max),
               avg(mem_used)::bigint, avg(disk_used)::bigint, max(net_rx), max(net_tx), sum(samples)
        FROM metric_samples
        WHERE ${isOldMinute}
        GROUP BY service_id, service_type, date_trunc('hour', bucket)
        ON CONFLICT (service_id, resolution, bucket) DO NOTHING
      `);
      await tx.execute(sql`DELETE FROM metric_samples WHERE ${isOldMinute}`);
    });
    await this.db.execute(sql`
      DELETE FROM metric_samples
      WHERE resolution = '1h' AND bucket < now() - make_interval(days => ${hoursForDays})
    `);
  }
}
