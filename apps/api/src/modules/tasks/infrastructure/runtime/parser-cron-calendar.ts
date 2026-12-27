import {
  assertValidCron,
  InvalidCronError,
  nextRuns,
} from "../../../../shared/infrastructure/queue/cron";
import { DomainError } from "../../../../shared/domain/errors";

import type { CronCalendar } from "../../domain/cron-calendar";

/** With the parser BullMQ uses, so that what is accepted is really scheduled. */
export const parserCronCalendar: CronCalendar = {
  assertValid(cron, timezone) {
    try {
      assertValidCron(cron, timezone);
    } catch (err) {
      const message = err instanceof InvalidCronError ? err.message : "Invalid cron expression";
      throw new DomainError("BAD_REQUEST", message);
    }
  },
  next: (cron, timezone, count) => nextRuns(cron, timezone, count),
};
