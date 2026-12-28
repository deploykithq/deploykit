import { findVisible } from "@/modules/databases/application/find-database";

import type { BackupFile, BackupFiles } from "@/modules/databases/domain/backups";
import type { DatabaseAccess } from "@/modules/databases/domain/database-access";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";
import type { ListBackupsQuery } from "./list-backups.query";

export class ListBackupsHandler {
  constructor(
    private readonly access: DatabaseAccess,
    private readonly databases: DatabaseRepository,
    private readonly files: BackupFiles,
  ) {}

  async execute({ actor, databaseId }: ListBackupsQuery): Promise<BackupFile[]> {
    const database = await findVisible(this.access, this.databases, actor, databaseId);
    return this.files.list(database).catch(() => []);
  }
}
