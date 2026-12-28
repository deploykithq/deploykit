import { assertIsAdmin } from "@/shared/domain/project-role";
import { databaseNotFound } from "@/modules/databases/application/find-database";

import type { AuditLog } from "@/shared/application/audit.port";
import type { BackupScheduler } from "@/modules/databases/domain/backups";
import type { DatabaseAccess } from "@/modules/databases/domain/database-access";
import type { DatabaseRuntime } from "@/modules/databases/domain/database-runtime";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";
import type { DeleteDatabaseCommand } from "./delete-database.command";

export class DeleteDatabaseHandler {
  constructor(
    private readonly access: DatabaseAccess,
    private readonly databases: DatabaseRepository,
    private readonly runtime: DatabaseRuntime,
    private readonly scheduler: BackupScheduler,
    private readonly audit: AuditLog<"database.delete", "database">,
  ) {}

  async execute({ actor, databaseId }: DeleteDatabaseCommand): Promise<void> {
    const database = await this.databases.findById(databaseId);
    if (!database) throw databaseNotFound();
    assertIsAdmin(await this.access.roleIn(actor.user, database.projectId));

    // Best effort: a container that is already gone must not keep the database.
    if (database.containerId) {
      await this.runtime.remove(database.serverId, database.containerId).catch(() => {});
    }
    await this.databases.delete(databaseId);
    await this.scheduler.remove(databaseId);

    await this.audit.record(actor, {
      action: "database.delete",
      resourceType: "database",
      resourceId: database.id,
      resourceName: database.name,
      metadata: { type: database.type },
    });
  }
}
