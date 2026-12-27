import type { ContainerStats } from "dockerode";
import type { ContainerUsage } from "./docker-host";

const round = (value: number): number => Math.round(value * 100) / 100;

/** What Docker's API tells about a container, in the terms of `docker stats`. */
export const usageIn = (stats: ContainerStats): ContainerUsage => {
  const { cpu_stats: cpu, precpu_stats: before, memory_stats: memory } = stats;
  const busy = cpu.cpu_usage.total_usage - before.cpu_usage.total_usage;
  const elapsed = cpu.system_cpu_usage - before.system_cpu_usage;
  const used = memory.usage - (memory.stats?.cache ?? 0);
  const networks = Object.values(stats.networks ?? {});
  return {
    cpu: elapsed > 0 ? round((busy / elapsed) * (cpu.online_cpus || 1) * 100) : 0,
    memory: {
      used,
      total: memory.limit,
      percent: memory.limit > 0 ? round((used / memory.limit) * 100) : 0,
    },
    network: {
      rx: networks.reduce((sum, { rx_bytes }) => sum + (rx_bytes ?? 0), 0),
      tx: networks.reduce((sum, { tx_bytes }) => sum + (tx_bytes ?? 0), 0),
    },
  };
};

const UNITS: Record<string, number> = {
  b: 1,
  kb: 1e3,
  mb: 1e6,
  gb: 1e9,
  tb: 1e12,
  kib: 2 ** 10,
  mib: 2 ** 20,
  gib: 2 ** 30,
  tib: 2 ** 40,
};

/** `1.23GiB` in bytes. */
const bytesIn = (size = ""): number => {
  const [, value, unit] = /([\d.]+)\s*(\w+)/.exec(size) ?? [];
  return value ? Math.round(parseFloat(value) * (UNITS[unit!.toLowerCase()] ?? 1)) : 0;
};

/** To be given to `docker stats --format`. */
export const USAGE_FORMAT = "{{.CPUPerc}}|||{{.MemUsage}}|||{{.MemPerc}}|||{{.NetIO}}";

/** Reads what `docker stats` prints with that format. */
export const parseUsage = (line: string): ContainerUsage => {
  const [cpu = "", memory = "", percent = "", network = ""] = line.trim().split("|||");
  const [used, total] = memory.split("/");
  const [rx, tx] = network.split("/");
  return {
    cpu: parseFloat(cpu) || 0,
    memory: { used: bytesIn(used), total: bytesIn(total), percent: parseFloat(percent) || 0 },
    network: { rx: bytesIn(rx), tx: bytesIn(tx) },
  };
};
