import { fireNotification } from "@/modules/notifications/notifications.api";

import type { BackupNews } from "@/modules/game-servers/domain/backup-news";
import type { GameServer } from "@/modules/game-servers/domain/game-server.entity";

const tell = (
  { id, name, projectId }: GameServer,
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
    meta: { gameServerId: id, gameServerName: name, ...meta },
  }).catch(() => {});

export const notifierBackupNews: BackupNews = {
  completed(server, sizeBytes) {
    const size = Math.round(sizeBytes / 1024 / 1024);
    const message = `World backup of game server "${server.name}" completed (${size} MB).`;
    tell(server, "backup.completed", "Backup completed", message);
  },
  failed(server, error) {
    const message = `World backup of game server "${server.name}" failed: ${error}`;
    tell(server, "backup.failed", "Backup failed", message, { error });
  },
};
