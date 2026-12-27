import { docker } from "../../../../lib/docker";
import { DockerService } from "../../../../services/docker";

import type { ContainerStats } from "dockerode";
import type { Container, Containers } from "../../domain/containers";
import type { Usage } from "../../domain/metrics";

const local = new DockerService();

const round = (value: number): number => Math.round(value * 100) / 100;

const usageIn = (stats: ContainerStats): Usage => {
  const { cpu_stats: cpu, precpu_stats: before, memory_stats: memory } = stats;
  const used = cpu.cpu_usage.total_usage - before.cpu_usage.total_usage;
  const elapsed = cpu.system_cpu_usage - before.system_cpu_usage;
  const memUsed = memory.usage - (memory.stats?.cache ?? 0);
  const networks = Object.values(stats.networks ?? {});
  return {
    cpu: elapsed > 0 ? round((used / elapsed) * (cpu.online_cpus || 1) * 100) : 0,
    memUsed,
    memTotal: memory.limit,
    memPercent: memory.limit > 0 ? round((memUsed / memory.limit) * 100) : 0,
    netRx: networks.reduce((sum, { rx_bytes }) => sum + (rx_bytes ?? 0), 0),
    netTx: networks.reduce((sum, { tx_bytes }) => sum + (tx_bytes ?? 0), 0),
  };
};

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
    const containers = await local.listServiceContainers(stackId);
    return containers.filter(({ state }) => state === "running");
  },

  async usageOf(containerId) {
    try {
      return usageIn(await docker.getContainer(containerId).stats({ stream: false }));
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
