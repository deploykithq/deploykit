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

/** What a container, or all of a stack's, was using. */
export type Usage = Omit<LiveSample, "ts" | "diskUsed">;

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

const percent = (value: number): number => Math.round(value * 100) / 100;

export const totalOf = (usages: Usage[]): Usage => {
  const sum = (key: keyof Usage) => usages.reduce((total, usage) => total + usage[key], 0);
  const memUsed = sum("memUsed");
  const memTotal = sum("memTotal");
  return {
    cpu: percent(sum("cpu")),
    memUsed,
    memTotal,
    memPercent: memTotal > 0 ? percent((memUsed / memTotal) * 100) : 0,
    netRx: sum("netRx"),
    netTx: sum("netTx"),
  };
};

/** The samples of one minute, as the history keeps them. */
export interface MinuteSummary {
  bucket: Date;
  cpuAvg: number;
  cpuMax: number;
  memAvg: number;
  memMax: number;
  memUsed: number;
  diskUsed: number;
  netRx: number;
  netTx: number;
  samples: number;
}

const MINUTE_MS = 60_000;

const summaryOf = (bucket: number, samples: LiveSample[]): MinuteSummary => {
  const average = (valueOf: (sample: LiveSample) => number) =>
    samples.reduce((sum, sample) => sum + valueOf(sample), 0) / samples.length;
  // Traffic is counted since the container started: the latest is the total.
  const last = samples.reduce((a, b) => (b.ts > a.ts ? b : a));
  return {
    bucket: new Date(bucket),
    cpuAvg: average(({ cpu }) => cpu),
    cpuMax: Math.max(...samples.map(({ cpu }) => cpu)),
    memAvg: average(({ memPercent }) => memPercent),
    memMax: Math.max(...samples.map(({ memPercent }) => memPercent)),
    memUsed: Math.round(average(({ memUsed }) => memUsed)),
    diskUsed: Math.round(average(({ diskUsed }) => diskUsed ?? 0)),
    netRx: last.netRx,
    netTx: last.netTx,
    samples: samples.length,
  };
};

export const summarizeByMinute = (samples: LiveSample[]): MinuteSummary[] => {
  const minutes = new Map<number, LiveSample[]>();
  for (const sample of samples) {
    const minute = Math.floor(sample.ts / MINUTE_MS) * MINUTE_MS;
    minutes.set(minute, [...(minutes.get(minute) ?? []), sample]);
  }
  return [...minutes].map(([minute, its]) => summaryOf(minute, its));
};
