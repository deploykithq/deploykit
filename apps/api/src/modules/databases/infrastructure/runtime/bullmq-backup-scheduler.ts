import { backupQueue, scheduleBackups, unscheduleBackups } from "./backup-queue";

import type { BackupScheduler } from "../../domain/backups";
import type { Database } from "../../domain/database.entity";

export class BullmqBackupScheduler implements BackupScheduler {
  async runNow(databaseId: string): Promise<void> {
    await backupQueue.add("backup", { databaseId });
  }

  async sync(database: Database): Promise<void> {
    await scheduleBackups(database.toState());
  }

  async remove(databaseId: string): Promise<void> {
    await unscheduleBackups(databaseId);
  }
}
