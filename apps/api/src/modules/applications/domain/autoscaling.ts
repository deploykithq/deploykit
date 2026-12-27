/** When to add and take replicas. A null target is not looked at. */
export interface ScalingPolicy {
  min: number;
  max: number;
  /** Percent of what each replica may use. */
  cpuTarget: number | null;
  memoryTarget: number | null;
  /** How long it keeps still after scaling. */
  cooldownMs: number;
}

/** What the replicas use on average, in percent of what each may. */
export interface Load {
  cpu: number;
  memory: number;
}

/** What has been seen of an application so far. */
export interface ScalingMemory {
  /** Since when the load is over target. */
  highSince: number | null;
  /** Since when it is so low that a replica could go. */
  lowSince: number | null;
  lastScaledAt: number;
}

export const NOTHING_SEEN: ScalingMemory = { highSince: null, lowSince: null, lastScaledAt: 0 };

/** Quick to add and slow to take away, so that it does not go back and forth. */
const ADD_AFTER_MS = 60_000;
const TAKE_AFTER_MS = 5 * 60_000;
/** One goes only when the load is under this share of the target. */
const LOW_SHARE = 0.5;

export const observe = (
  policy: ScalingPolicy,
  load: Load,
  memory: ScalingMemory,
  now: number,
): ScalingMemory => {
  const targets = [
    [load.cpu, policy.cpuTarget],
    [load.memory, policy.memoryTarget],
  ].filter((pair): pair is [number, number] => pair[1] !== null);
  const isHigh = targets.some(([value, target]) => value > target);
  const isLow = targets.every(([value, target]) => value < target * LOW_SHARE);
  return {
    ...memory,
    highSince: isHigh ? (memory.highSince ?? now) : null,
    lowSince: isLow ? (memory.lowSince ?? now) : null,
  };
};

/** How many replicas there should be. Its bounds count even while it keeps still. */
export const replicasFor = (
  { min, max, cooldownMs }: ScalingPolicy,
  { highSince, lowSince, lastScaledAt }: ScalingMemory,
  current: number,
  now: number,
): number => {
  const hasLasted = (since: number | null, ms: number) => since !== null && now - since >= ms;
  let wanted = current;
  if (now - lastScaledAt >= cooldownMs) {
    if (hasLasted(highSince, ADD_AFTER_MS)) wanted = current + 1;
    else if (hasLasted(lowSince, TAKE_AFTER_MS)) wanted = current - 1;
  }
  return Math.min(max, Math.max(min, wanted));
};
