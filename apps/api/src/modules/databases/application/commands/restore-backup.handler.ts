import { DomainError } from "@/shared/domain/errors";
import { findOperable } from "@/modules/databases/application/find-database";

import type { AuditLog } from "@/shared/application/audit.port";
import type { BackupFiles } from "@/modules/databases/domain/backups";
import type { DatabaseAccess } from "@/modules/databases/domain/database-access";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";
import type { RestoreBackupCommand } from "./restore-backup.command";

export class RestoreBackupHandler {
  constructor(
    private readonly access: DatabaseAccess,
    private readonly databases: DatabaseRepository,
    private readonly files: BackupFiles,
    private readonly audit: AuditLog<"database.restore", "database">,
  ) {}

  async execute({ actor, databaseId, filename }: RestoreBackupCommand): Promise<void> {
    const database = await findOperable(this.access, this.databases, actor, databaseId);
    if (!(await this.files.has(database, filename))) {
      throw new DomainError("NOT_FOUND", "Backup file not found");
    }
    if (!database.containerId) throw new DomainError("BAD_REQUEST", "No running container");
    await this.files.restore(database, filename);

    await this.audit.record(actor, {
      action: "database.restore",
      resourceType: "database",
      resourceId: database.id,
      resourceName: database.name,
      metadata: { filename, type: database.type },
    });
  }
}
