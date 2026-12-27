import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate } from "@/shared/domain/project-role";

import type { AuditLog } from "@/shared/application/audit.port";
import type { DatabaseAccess } from "@/modules/databases/domain/database-access";
import type { DatabaseRuntime } from "@/modules/databases/domain/database-runtime";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";
import type { StopDatabaseCommand } from "./stop-database.command";

export class StopDatabaseHandler {
  constructor(
    private readonly access: DatabaseAccess,
    private readonly databases: DatabaseRepository,
    private readonly runtime: DatabaseRuntime,
    private readonly audit: AuditLog<"database.stop", "database">,
  ) {}

  async execute({ actor, databaseId }: StopDatabaseCommand): Promise<void> {
    const database = await this.databases.findById(databaseId);
    if (!database?.containerId) throw new DomainError("BAD_REQUEST", "No running container");
    assertCanOperate(await this.access.roleIn(actor.user, database.projectId));

    await this.runtime.stop(database.serverId, database.containerId);
    database.changeStatus("stopped");
    await this.databases.save(database);

    await this.audit.record(actor, {
      action: "database.stop",
      resourceType: "database",
      resourceId: database.id,
      resourceName: database.name,
    });
  }
}
