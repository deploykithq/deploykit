import type { Containers } from "@/modules/monitoring/domain/containers";
import type { RunningServices } from "@/modules/monitoring/domain/running-service";
import type { SampleStore } from "@/modules/monitoring/domain/sample-store";
import type { Turns } from "@/modules/monitoring/domain/turns";

const TURN = "metrics:disk:lock";
/** Less than the time between two, in case one dies without giving its turn back. */
const TURN_SEC = 240;

/** Measures the disk of every running service, apart from the rest as it is slow. */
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
      const running = await this.services.list();
      if (running.length > 0) await this.samples.saveDisk(await this.containers.diskOf(running));
    } finally {
      await this.turns.giveBack(TURN);
    }
  }
}
