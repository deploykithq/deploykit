import type { Database } from "./database.entity";

export interface BackupFile {
  filename: string;
  size: number;
  /** ISO 8601. */
  createdAt: string;
}

/**
 * Port: the backups already made. A filename comes from the client: only its
 * last part counts, so it cannot reach another database's.
 */
export interface BackupFiles {
  /** Returns its filename. Nothing is left behind if it fails. */
  create(database: Database): Promise<string>;
  /** Deletes the ones older than the database's retention. */
  prune(database: Database): Promise<void>;
  list(database: Database): Promise<BackupFile[]>;
  has(database: Database, filename: string): Promise<boolean>;
  /** Nothing happens if there is no such file. */
  delete(database: Database, filename: string): Promise<void>;
  /** Replaces what the database holds. */
  restore(database: Database, filename: string): Promise<void>;
}

/** Port: when backups are made. */
export interface BackupScheduler {
  runNow(databaseId: string): Promise<void>;
  /** Makes the schedule match the database's configuration, starting now. */
  sync(database: Database): Promise<void>;
  remove(databaseId: string): Promise<void>;
}
