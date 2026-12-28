import { canView, canViewSecrets } from "@/shared/domain/project-role";
import { connectionString } from "@/modules/databases/domain/connection-string";
import { databaseNotFound } from "@/modules/databases/application/find-database";

import type { ProjectRole } from "@/shared/domain/project-role";
import type { DatabaseAccess } from "@/modules/databases/domain/database-access";
import type { Database, DatabaseState } from "@/modules/databases/domain/database.entity";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";
import type { PasswordVault } from "@/modules/databases/domain/password-vault";
import type { GetDatabaseQuery } from "./get-database.query";

const HIDDEN = "••••••••";

export type DatabaseWithRole = Omit<DatabaseState, "dbPassword"> & {
  /** Always hidden. The connection string has it, for whoever may see it. */
  dbPassword: string;
  connectionString: string;
  canViewSecrets: boolean;
  projectRole: ProjectRole;
};

export class GetDatabaseHandler {
  constructor(
    private readonly access: DatabaseAccess,
    private readonly databases: DatabaseRepository,
    private readonly vault: PasswordVault,
  ) {}

  async execute({ actor, databaseId }: GetDatabaseQuery): Promise<DatabaseWithRole> {
    const database = await this.databases.findById(databaseId);
    const projectRole = database ? await this.access.roleIn(actor.user, database.projectId) : null;
    if (!database || !projectRole || !canView(projectRole)) throw databaseNotFound();

    const showSecrets = canViewSecrets(projectRole);
    const state = database.toState();
    return {
      ...state,
      connectionString: showSecrets ? this.connectionStringOf(database) : "",
      dbPassword: HIDDEN,
      canViewSecrets: showSecrets,
      projectRole,
    };
  }

  private connectionStringOf(database: Database): string {
    const state = database.toState();
    return connectionString({
      type: state.type,
      host: database.containerName,
      port: state.internalPort,
      user: state.dbUser ?? "",
      password: state.dbPassword ? this.vault.open(state.dbPassword) : "",
      database: state.databaseName ?? "",
      replicaSet: state.replicaSet,
    });
  }
}
