import type { GameBackup } from "./game-backup";

export interface GameBackupRepository {
  /** Newest first. */
  listOf(serverId: string): Promise<GameBackup[]>;
  /** Only if it is that server's. */
  find(serverId: string, backupId: string): Promise<GameBackup | null>;
  /** Adds it, or writes how it goes. */
  save(backup: GameBackup): Promise<void>;
  delete(backupId: string): Promise<void>;
}
