/** Port: reads cron patterns, exactly as the scheduler will. */
export interface CronCalendar {
  /** Refuses with BAD_REQUEST a pattern that would never be scheduled. */
  assertValid(cron: string, timezone: string): void;
  /** The next `count` times, for a valid pattern. */
  next(cron: string, timezone: string, count: number): Date[];
}
