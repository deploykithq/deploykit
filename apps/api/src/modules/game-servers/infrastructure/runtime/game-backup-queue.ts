import { eq } from "drizzle-orm";

import { db } from "../../../../db/index";
import { gameServers } from "../../../../db/schema/index";
import { CronSchedules } from "../../../../shared/infrastructure/queue/cron-schedules";
import { createQueue } from "../../../../shared/infrastructure/queue/job-queue";

import type { GameServerT } from "../../../../db/schema/index";

/**
 * World backups and restores of game servers. One queue for both, with
 * concurrency 1 in the worker, so a restore never overlaps a backup of the
 * same world — and a "safety backup, then restore" pair runs in order. No
 * retries: a backup that failed half-way is recorded as failed, and a restore
 * must never be replayed behind the user's back.
 */
export const gameBackupQueue = createQueue("game-backup", {
  keep: { completed: 100, failed: 50 },
});

/** Without a time zone, like those of the databases. */
const schedules = new CronSchedules(gameBackupQueue, {
  prefix: "gamebackup",
  jobName: "backup",
  dataOf: (gameServerId) => ({ gameServerId, trigger: "schedule" }),
  owner: "Game server",
  what: "backup cron",
});

type BackupCron = Pick<GameServerT, "id" | "backupEnabled" | "backupCron">;

export const scheduleGameBackups = ({ id, backupEnabled, backupCron }: BackupCron): Promise<void> =>
  schedules.set(id, backupEnabled && backupCron ? { pattern: backupCron } : null);

export const unscheduleGameBackups = (gameServerId: string): Promise<void> =>
  schedules.remove(gameServerId);

export const restoreGameBackupSchedules = async (): Promise<void> => {
  const rows = await db.query.gameServers.findMany({
    where: eq(gameServers.backupEnabled, true),
    columns: { id: true, backupCron: true },
  });
  await schedules.restore(
    rows.flatMap(({ id, backupCron }) => (backupCron ? [{ id, pattern: backupCron }] : [])),
  );
};
