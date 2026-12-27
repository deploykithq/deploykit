import type { Database } from "./database.entity";

/** Port: tells the project's channels. It never fails, nor is waited for. */
export interface BackupNews {
  completed(database: Database): void;
  failed(database: Database, error: string): void;
}
