import { assertValidCron } from "./cron";

import type { Queue } from "bullmq";

interface CronT {
  pattern: string;
  /** Without one, the local time of this process. */
  timezone?: string;
}

interface CronSchedulesOptions {
  /** What goes before the id. Several kinds may share a queue. */
  prefix: string;
  /** Of the job each time adds, and what it carries. */
  jobName: string;
  dataOf: (id: string) => Record<string, unknown>;
  /** For the logs: "Task", "backup cron". */
  owner: string;
  what: string;
}

/**
 * What a queue does by itself, by cron. BullMQ keeps it in Redis, reads the
 * pattern and lets a single API process add each job. The database is what
 * counts: every change must call `set` or `remove`, and `restore` puts both in
 * step at boot.
 */
export class CronSchedules {
  constructor(
    private readonly queue: Queue,
    private readonly options: CronSchedulesOptions,
  ) {}

  /** Nothing is left scheduled without a cron. */
  async set(id: string, cron: CronT | null): Promise<void> {
    if (!cron) return this.remove(id);
    assertValidCron(cron.pattern, cron.timezone ?? "UTC");
    await this.upsert(id, cron);
  }

  async remove(id: string): Promise<void> {
    await this.queue.removeJobScheduler(this.keyOf(id)).catch(() => {});
  }

  /** Leaves these and none else, apart from those of another kind. */
  async restore(wanted: (CronT & { id: string })[]): Promise<void> {
    const { owner, what, prefix } = this.options;
    const valid = wanted.filter(({ id, pattern, timezone }) => {
      try {
        assertValidCron(pattern, timezone ?? "UTC");
        return true;
      } catch (err) {
        const why = err instanceof Error ? err.message : err;
        console.error(`[scheduler] ${owner} ${id} has an invalid ${what}, not scheduled: ${why}`);
        return false;
      }
    });

    const existing = (await this.queue.getJobSchedulers(0, -1)).map(({ key }) => key);
    for (const { id, ...cron } of valid) await this.upsert(id, cron);

    const keys = new Set(valid.map(({ id }) => this.keyOf(id)));
    for (const key of existing) {
      if (!key.startsWith(`${prefix}:`) || keys.has(key)) continue;
      await this.queue.removeJobScheduler(key).catch(() => {});
    }
    console.log(`[scheduler] ${owner}: ${valid.length} scheduled`);
  }

  private keyOf(id: string): string {
    return `${this.options.prefix}:${id}`;
  }

  private async upsert(id: string, { pattern, timezone }: CronT): Promise<void> {
    const { jobName, dataOf } = this.options;
    await this.queue.upsertJobScheduler(
      this.keyOf(id),
      { pattern, ...(timezone && { tz: timezone }) },
      { name: jobName, data: dataOf(id) },
    );
  }
}
