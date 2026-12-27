import { eq } from "drizzle-orm";

import { db } from "../../../../db/index";
import { databases } from "../../../../db/schema/index";
import { CronSchedules } from "../../../../shared/infrastructure/queue/cron-schedules";
import { createQueue } from "../../../../shared/infrastructure/queue/job-queue";

import type { DatabaseT } from "../../../../db/schema/index";

/** The only queue that tries a failed job again. */
export const backupQueue = createQueue("backup", {
  keep: { completed: 100, failed: 50 },
  retry: { attempts: 3, firstDelayMs: 5000 },
});

/** Without a time zone, on purpose: backups go by the clock of the server. */
const schedules = new CronSchedules(backupQueue, {
  prefix: "backup",
  jobName: "backup",
  dataOf: (databaseId) => ({ databaseId }),
  owner: "Database",
  what: "backup cron",
});

type BackupCron = Pick<DatabaseT, "id" | "backupEnabled" | "backupCron">;

export const scheduleBackups = ({ id, backupEnabled, backupCron }: BackupCron): Promise<void> =>
  schedules.set(id, backupEnabled && backupCron ? { pattern: backupCron } : null);

export const unscheduleBackups = (databaseId: string): Promise<void> =>
  schedules.remove(databaseId);

export const restoreBackupSchedules = async (): Promise<void> => {
  const rows = await db.query.databases.findMany({ where: eq(databases.backupEnabled, true) });
  await schedules.restore(
    rows.flatMap(({ id, backupCron }) => (backupCron ? [{ id, pattern: backupCron }] : [])),
  );
};
