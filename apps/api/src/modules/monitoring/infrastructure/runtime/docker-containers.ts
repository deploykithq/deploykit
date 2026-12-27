import { docker } from "../../../../shared/infrastructure/docker/docker-daemon";
import { usageIn } from "../../../../shared/infrastructure/docker/container-usage";
import { localDocker } from "../../../../shared/infrastructure/docker/local-docker";

import type { Container, Containers } from "../../domain/containers";

/** The part of `docker system df` that is used here. */
interface DiskReportI {
  Containers?: {
    Id: string;
    SizeRw?: number;
    Labels?: Record<string, string>;
    Mounts?: { Type?: string; Name?: string }[];
  }[];
  Volumes?: { Name: string; UsageData?: { Size?: number } }[];
}

/** Some ids are stored short. */
const shortId = (id: string): string => id.slice(0, 12);

export const dockerContainers: Containers = {
  async runningOf(stackId): Promise<Container[]> {
    const containers = await localDocker.listServiceContainers(stackId);
    return containers.filter(({ state }) => state === "running");
  },

  async usageOf(containerId) {
    try {
      const stats = await docker.getContainer(containerId).stats({ stream: false });
      const { cpu, memory, network } = usageIn(stats);
      return {
        cpu,
        memUsed: memory.used,
        memTotal: memory.total,
        memPercent: memory.percent,
        netRx: network.rx,
        netTx: network.tx,
      };
    } catch (err) {
      if (/No such container|not running/.test((err as Error).message)) return null;
      throw err;
    }
  },

  async diskOf(services) {
    const report = (await docker.df()) as DiskReportI;
    // Docker says -1 when it has not worked a size out.
    const volumes = new Map(
      report.Volumes?.map(({ Name, UsageData }) => [Name, Math.max(0, UsageData?.Size ?? 0)]),
    );
    const all = report.Containers ?? [];
    return new Map(
      services.map(({ id, containerId }) => {
        const own = all.filter(
          ({ Id, Labels }) =>
            Labels?.["deploykit.service"] === id ||
            (containerId !== null && shortId(Id) === shortId(containerId)),
        );
        // One that several of them share is there only once.
        const mounted = new Set(
          own.flatMap(({ Mounts }) =>
            (Mounts ?? []).flatMap(({ Type, Name }) => (Type === "volume" && Name ? [Name] : [])),
          ),
        );
        const written = own.reduce((sum, { SizeRw }) => sum + (SizeRw ?? 0), 0);
        const inVolumes = [...mounted].reduce((sum, name) => sum + (volumes.get(name) ?? 0), 0);
        return [id, written + inVolumes];
      }),
    );
  },
};
