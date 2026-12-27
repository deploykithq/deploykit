import { findOperable } from "@/modules/databases/application/find-database";

import type { BackupFiles } from "@/modules/databases/domain/backups";
import type { DatabaseAccess } from "@/modules/databases/domain/database-access";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";
import type { DeleteBackupCommand } from "./delete-backup.command";

export class DeleteBackupHandler {
  constructor(
    private readonly access: DatabaseAccess,
    private readonly databases: DatabaseRepository,
    private readonly files: BackupFiles,
  ) {}

  async execute({ actor, databaseId, filename }: DeleteBackupCommand): Promise<void> {
    const database = await findOperable(this.access, this.databases, actor, databaseId);
    await this.files.delete(database, filename);
  }
}
