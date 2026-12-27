import type { BackupNews } from "@/modules/databases/domain/backup-news";
import type { BackupFiles } from "@/modules/databases/domain/backups";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";

/** For the worker: a backup that was asked for, or whose time has come. */
export class RunBackupHandler {
  constructor(
    private readonly databases: DatabaseRepository,
    private readonly files: BackupFiles,
    private readonly news: BackupNews,
  ) {}

  async execute(databaseId: string): Promise<void> {
    const database = await this.databases.findById(databaseId);
    if (!database) throw new Error("Database not found");
    try {
      await this.files.create(database);
      // Only once there is a new one: a failing backup must not end with none.
      await this.files.prune(database);
    } catch (err) {
      this.news.failed(database, err instanceof Error ? err.message : String(err));
      throw err;
    }
    this.news.completed(database);
  }
}
