import type { GameBackup } from "./game-backup";

/** Port: the backups' files. */
export interface BackupArchives {
  /** Does not fail: a file left behind must not keep its record. */
  delete(backup: GameBackup): Promise<void>;
}
