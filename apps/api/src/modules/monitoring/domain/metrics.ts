const HOUR_MS = 60 * 60 * 1000;

const RANGE_MS = {
  "1h": HOUR_MS,
  "6h": 6 * HOUR_MS,
  "24h": 24 * HOUR_MS,
  "7d": 7 * 24 * HOUR_MS,
  "30d": 30 * 24 * HOUR_MS,
};

export type TimeRange = keyof typeof RANGE_MS;
/** Averages by the minute, which are not kept for long, or by the hour. */
export type Resolution = "1m" | "1h";

/** What was measured at one moment. */
export interface LiveSample {
  ts: number;
  cpu: number;
  memPercent: number;
  memUsed: number;
  memTotal: number;
  netRx: number;
  netTx: number;
  /** Missing in samples from before it was measured. */
  diskUsed?: number;
}

export interface MetricPoint {
  ts: number;
  cpu: number;
  cpuMax: number;
  mem: number;
  memMax: number;
  memUsed: number;
  disk: number;
  netRx: number;
  netTx: number;
}

export const startOf = (range: TimeRange): Date => new Date(Date.now() - RANGE_MS[range]);

export const resolutionFor = (range: TimeRange): Resolution =>
  RANGE_MS[range] <= RANGE_MS["24h"] ? "1m" : "1h";

const pointOf = (sample: LiveSample): MetricPoint => ({
  ts: sample.ts,
  cpu: sample.cpu,
  cpuMax: sample.cpu,
  mem: sample.memPercent,
  memMax: sample.memPercent,
  memUsed: sample.memUsed,
  disk: sample.diskUsed ?? 0,
  netRx: sample.netRx,
  netTx: sample.netTx,
});

/** The last minute is only stored once it is over, so it comes from the live ones. */
export const withLive = (stored: MetricPoint[], live: LiveSample[]): MetricPoint[] => {
  const last = stored.at(-1)?.ts ?? 0;
  return [...stored, ...live.filter((sample) => sample.ts > last).map(pointOf)];
};
