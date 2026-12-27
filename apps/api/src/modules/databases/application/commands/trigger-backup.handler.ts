import { findOperable } from "@/modules/databases/application/find-database";

import type { AuditLog } from "@/shared/application/audit.port";
import type { BackupScheduler } from "@/modules/databases/domain/backups";
import type { DatabaseAccess } from "@/modules/databases/domain/database-access";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";
import type { TriggerBackupCommand } from "./trigger-backup.command";

export class TriggerBackupHandler {
  constructor(
    private readonly access: DatabaseAccess,
    private readonly databases: DatabaseRepository,
    private readonly scheduler: BackupScheduler,
    private readonly audit: AuditLog<"database.backup", "database">,
  ) {}

  async execute({ actor, databaseId }: TriggerBackupCommand): Promise<void> {
    const database = await findOperable(this.access, this.databases, actor, databaseId);
    await this.scheduler.runNow(database.id);

    await this.audit.record(actor, {
      action: "database.backup",
      resourceType: "database",
      resourceId: database.id,
      resourceName: database.name,
      metadata: { manual: true },
    });
  }
}
