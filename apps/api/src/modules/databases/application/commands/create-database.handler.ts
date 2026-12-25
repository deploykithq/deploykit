import { assertCanOperate } from "../../../../shared/domain/project-role";
import { connectionString } from "../../domain/connection-string";
import { Database } from "../../domain/database.entity";

import type { AuditLog } from "../../../../shared/application/audit.port";
import type { DatabaseAccess } from "../../domain/database-access";
import type { DatabaseEngines } from "../../domain/database-engines";
import type { PublicDatabase } from "../../domain/database.entity";
import type { DatabaseRepository } from "../../domain/database.repository";
import type { PasswordVault } from "../../domain/password-vault";
import type { DatabaseProvisioner } from "../database-provisioner";
import type { CreateDatabaseCommand } from "./create-database.command";

/** The only time the password is shown on its own. */
export type CreatedDatabase = PublicDatabase & {
  connectionString: string;
  generatedPassword: string;
};

export class CreateDatabaseHandler {
  constructor(
    private readonly access: DatabaseAccess,
    private readonly databases: DatabaseRepository,
    private readonly vault: PasswordVault,
    private readonly engines: DatabaseEngines,
    private readonly provisioner: DatabaseProvisioner,
    private readonly audit: AuditLog<"database.create", "database">,
  ) {}

  async execute({ actor, input }: CreateDatabaseCommand): Promise<CreatedDatabase> {
    assertCanOperate(await this.access.roleIn(actor.user, input.projectId));

    const password = this.vault.generate();
    const database = Database.create(
      input,
      this.engines.defaultsOf(input.type),
      this.vault.seal(password),
    );
    await this.databases.save(database);
    const created = database.toPublic();
    await this.provisioner.provision(database, password);

    await this.audit.record(actor, {
      action: "database.create",
      resourceType: "database",
      resourceId: database.id,
      resourceName: database.name,
      metadata: { type: database.type, projectId: database.projectId },
    });
    return {
      ...created,
      connectionString: connectionString({
        type: created.type,
        host: database.containerName,
        port: created.internalPort,
        user: created.dbUser ?? "",
        password,
        database: created.databaseName ?? "",
        replicaSet: created.replicaSet,
      }),
      generatedPassword: password,
    };
  }
}
