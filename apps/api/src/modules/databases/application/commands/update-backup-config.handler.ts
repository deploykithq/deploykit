import { assertCanOperate } from "@/shared/domain/project-role";

import type { AuditLog } from "@/shared/application/audit.port";
import type { BackupScheduler } from "@/modules/databases/domain/backups";
import type { DatabaseAccess } from "@/modules/databases/domain/database-access";
import type { PublicDatabase } from "@/modules/databases/domain/database.entity";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";
import type { UpdateBackupConfigCommand } from "./update-backup-config.command";

export class UpdateBackupConfigHandler {
  constructor(
    private readonly access: DatabaseAccess,
    private readonly databases: DatabaseRepository,
    private readonly scheduler: BackupScheduler,
    private readonly audit: AuditLog<"database.update_backup_config", "database">,
  ) {}

  async execute({ actor, databaseId, config }: UpdateBackupConfigCommand): Promise<PublicDatabase> {
    assertCanOperate(await this.access.roleOn(actor.user, databaseId));

    const database = await this.databases.findById(databaseId);
    if (!database) throw new Error(`Database ${databaseId} does not exist`);
    database.configureBackups(config);
    await this.databases.save(database);
    await this.scheduler.sync(database);

    await this.audit.record(actor, {
      action: "database.update_backup_config",
      resourceType: "database",
      resourceId: database.id,
      resourceName: database.name,
      metadata: { ...config },
    });
    return database.toPublic();
  }
}
