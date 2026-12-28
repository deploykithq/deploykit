import { fireNotification } from "@/modules/notifications/notifications.api";

import type { BackupNews } from "@/modules/databases/domain/backup-news";
import type { Database } from "@/modules/databases/domain/database.entity";

const tell = (
  { id, name, projectId }: Database,
  event: "backup.completed" | "backup.failed",
  title: string,
  message: string,
  meta: object = {},
): void =>
  void fireNotification({
    event,
    projectId,
    title: `${title}: ${name}`,
    message,
    meta: { databaseId: id, databaseName: name, ...meta },
  }).catch(() => {});

export const notifierBackupNews: BackupNews = {
  completed(database) {
    const { name, type } = database;
    const message = `Database backup for "${name}" (${type}) completed successfully.`;
    tell(database, "backup.completed", "Backup completed", message);
  },
  failed(database, error) {
    const message = `Database backup for "${database.name}" failed: ${error}`;
    tell(database, "backup.failed", "Backup failed", message, { error });
  },
};
