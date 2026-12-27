import type { Containers } from "../../domain/containers";
import type { RunningServices } from "../../domain/running-service";
import type { SampleStore } from "../../domain/sample-store";
import type { Turns } from "../../domain/turns";

const TURN = "metrics:disk:lock";
/** Less than the time between two, in case one dies without giving its turn back. */
const TURN_SEC = 240;

/** Measures the disk of applications and databases, apart from the rest as it is slow. */
export class MeasureDiskHandler {
  constructor(
    private readonly services: RunningServices,
    private readonly containers: Containers,
    private readonly samples: SampleStore,
    private readonly turns: Turns,
  ) {}

  async execute(): Promise<void> {
    if (!(await this.turns.take(TURN, TURN_SEC))) return;
    try {
      const measured = (await this.services.list()).flatMap(({ id, type, containerId }) =>
        containerId && (type === "application" || type === "database") ? [{ id, containerId }] : [],
      );
      if (measured.length === 0) return;
      const usageOf = await this.containers.diskUsage();
      await this.samples.saveDisk(
        new Map(measured.map(({ id, containerId }) => [id, usageOf(containerId)])),
      );
    } finally {
      await this.turns.giveBack(TURN);
    }
  }
}
