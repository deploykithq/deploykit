import { assertCanOperate } from "../../../../shared/domain/project-role";
import { findVisible } from "../find-database";

import type { AuditLog } from "../../../../shared/application/audit.port";
import type { DatabaseAccess } from "../../domain/database-access";
import type { DatabaseRuntime } from "../../domain/database-runtime";
import type { Database } from "../../domain/database.entity";
import type { DatabaseRepository } from "../../domain/database.repository";
import type { PasswordVault } from "../../domain/password-vault";
import type { DatabaseProvisioner } from "../database-provisioner";
import type { StartDatabaseCommand } from "./start-database.command";

export class StartDatabaseHandler {
  constructor(
    private readonly access: DatabaseAccess,
    private readonly databases: DatabaseRepository,
    private readonly vault: PasswordVault,
    private readonly runtime: DatabaseRuntime,
    private readonly provisioner: DatabaseProvisioner,
    private readonly audit: AuditLog<"database.create" | "database.restart", "database">,
  ) {}

  async execute({ actor, databaseId }: StartDatabaseCommand): Promise<{ provisioned: boolean }> {
    const database = await findVisible(this.access, this.databases, actor, databaseId);
    assertCanOperate(await this.access.roleIn(actor.user, database.projectId));

    // One imported from a configuration manifest has no container: the import
    // writes rows and never touches Docker, so its first start creates it.
    const provisioned = !database.containerId;
    if (database.containerId) {
      await this.runtime.start(database.serverId, database.containerId);
      database.changeStatus("running");
      await this.databases.save(database);
    } else {
      await this.provision(database);
    }

    await this.audit.record(actor, {
      action: provisioned ? "database.create" : "database.restart",
      resourceType: "database",
      resourceId: database.id,
      resourceName: database.name,
      ...(provisioned && { metadata: { provisioned, type: database.type } }),
    });
    return { provisioned };
  }

  /** With the stored password, so whatever has its connection string keeps working. */
  private async provision(database: Database): Promise<void> {
    const sealed = database.sealedPasswordToProvision();
    await this.provisioner.provision(database, sealed ? this.vault.open(sealed) : "");
  }
}
