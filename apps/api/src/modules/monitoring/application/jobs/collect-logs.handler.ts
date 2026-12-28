import type { Containers } from "@/modules/monitoring/domain/containers";
import type { LogStreams } from "@/modules/monitoring/domain/log-streams";
import type { RunningService, RunningServices } from "@/modules/monitoring/domain/running-service";

/** Follows every running container, so that its logs are kept with nobody watching. */
export class CollectLogsHandler {
  constructor(
    private readonly services: RunningServices,
    private readonly containers: Containers,
    private readonly streams: LogStreams,
  ) {}

  async execute(): Promise<void> {
    const owners = new Map<string, RunningService>();
    for (const service of await this.services.list()) {
      for (const id of await this.containersOf(service)) owners.set(id, service);
    }
    await Promise.all([...owners].map(([id, service]) => this.streams.follow(id, service)));
    for (const id of this.streams.followed()) if (!owners.has(id)) this.streams.stop(id);
  }

  private async containersOf({ id, type, containerId }: RunningService): Promise<string[]> {
    if (type !== "compose") return containerId ? [containerId] : [];
    // Compose recreates them freely, so they are looked up each time.
    const containers = await this.containers.runningOf(id).catch(() => []);
    return containers.map((container) => container.id);
  }
}
