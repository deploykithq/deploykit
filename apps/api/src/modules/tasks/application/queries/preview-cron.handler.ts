import type { CronCalendar } from "@/modules/tasks/domain/cron-calendar";

const PREVIEWED = 3;

/** When a pattern would run. It touches no data, so anyone may ask. */
export class PreviewCronHandler {
  constructor(private readonly calendar: CronCalendar) {}

  execute(cron: string, timezone: string): string[] {
    this.calendar.assertValid(cron, timezone);
    return this.calendar.next(cron, timezone, PREVIEWED).map((date) => date.toISOString());
  }
}
