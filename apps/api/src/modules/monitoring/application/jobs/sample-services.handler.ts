import { totalOf } from "@/modules/monitoring/domain/metrics";
import { forEachService } from "./for-each-service";

import type { Containers } from "@/modules/monitoring/domain/containers";
import type { ContainerUsage, MetricsFeed } from "@/modules/monitoring/domain/metrics-feed";
import type { RunningService, RunningServices } from "@/modules/monitoring/domain/running-service";
import type { SampleStore } from "@/modules/monitoring/domain/sample-store";
import type { AlertWatcher } from "./alert-watcher";

/** Measures every running service. */
export class SampleServicesHandler {
  constructor(
    private readonly services: RunningServices,
    private readonly containers: Containers,
    private readonly samples: SampleStore,
    private readonly feed: MetricsFeed,
    private readonly watcher: AlertWatcher,
  ) {}

  async execute(): Promise<void> {
    const running = await this.services.list();
    const disk = await this.samples.diskOf(running.map(({ id }) => id));
    await forEachService("metrics", running, async (service) => {
      const parts = await this.measure(service);
      if (parts.length === 0) return;
      // The history has one series by service, so a stack is its total.
      const usage = totalOf(parts.map((part) => part.usage));
      const sample = { ts: Date.now(), ...usage, diskUsed: disk.get(service.id) ?? 0 };
      await this.samples.add(service.id, sample);
      this.feed.publish(service, sample, parts);
      await this.watcher.check(service, usage);
    });
  }

  private async measure({
    id,
    name,
    type,
    containerId,
  }: RunningService): Promise<ContainerUsage[]> {
    if (type !== "compose") {
      const usage = containerId && (await this.containers.usageOf(containerId));
      return usage ? [{ name, usage }] : [];
    }
    const containers = await this.containers.runningOf(id);
    const parts = await Promise.all(
      containers.map(async (container) => {
        // One being recreated just misses this sample.
        const usage = await this.containers.usageOf(container.id).catch(() => null);
        return usage ? [{ name: container.name, usage }] : [];
      }),
    );
    return parts.flat();
  }
}
