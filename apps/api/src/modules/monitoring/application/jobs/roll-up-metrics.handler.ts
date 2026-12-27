import { summarizeByMinute } from "@/modules/monitoring/domain/metrics";
import { forEachService } from "./for-each-service";

import type { MetricHistory } from "@/modules/monitoring/domain/metric-history";
import type { RunningServices } from "@/modules/monitoring/domain/running-service";
import type { SampleStore } from "@/modules/monitoring/domain/sample-store";
import type { Turns } from "@/modules/monitoring/domain/turns";

const HOUR_SEC = 3600;

/** Moves the samples that are waiting into the history. */
export class RollUpMetricsHandler {
  constructor(
    private readonly services: RunningServices,
    private readonly samples: SampleStore,
    private readonly history: MetricHistory,
    private readonly turns: Turns,
  ) {}

  async execute(): Promise<void> {
    await forEachService("metrics-rollup", await this.services.list(), async (service) => {
      const pending = await this.samples.takePending(service.id);
      for (const summary of summarizeByMinute(pending)) await this.history.add(service, summary);
    });
    if (await this.turns.take("metrics:rollup:compact:lock", HOUR_SEC)) {
      await this.history.compact();
    }
  }
}
