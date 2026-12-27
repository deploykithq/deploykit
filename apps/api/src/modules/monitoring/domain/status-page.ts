export type PublicStatus = "operational" | "degraded" | "down";

const HOUR_MS = 60 * 60 * 1000;

export const statusOf = (isRunning: boolean, hasOpenAlert: boolean): PublicStatus => {
  if (!isRunning) return "down";
  return hasOpenAlert ? "degraded" : "operational";
};

/** As bad as the worst of them. */
export const overallOf = (statuses: PublicStatus[]): PublicStatus => {
  if (statuses.includes("down")) return "down";
  return statuses.includes("degraded") ? "degraded" : "operational";
};

/** The hours in which something was measured, and when the first one was. */
export interface MeasuredHours {
  hours: number;
  firstAt: Date | null;
}

/**
 * Percent of the hours in which the service was measured. A stopped container
 * is not, so that stands for being up; nobody checks from outside. Hours from
 * before the service existed do not count against it. Null if there is nothing
 * to go by.
 */
export const uptimeOf = (
  { hours, firstAt }: MeasuredHours,
  windowMs: number,
  now = Date.now(),
): number | null => {
  if (!firstAt || hours === 0) return null;
  const start = Math.max(now - windowMs, firstAt.getTime());
  const expected = Math.max(1, Math.floor((now - start) / HOUR_MS) + 1);
  return Math.round(Math.min(100, (hours / expected) * 100) * 10) / 10;
};
