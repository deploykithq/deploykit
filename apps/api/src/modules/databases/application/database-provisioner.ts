import type { DatabaseRuntime } from "../domain/database-runtime";
import type { Database } from "../domain/database.entity";
import type { DatabaseRepository } from "../domain/database.repository";

/** Creates the container of a database, whether new or imported without one. */
export class DatabaseProvisioner {
  constructor(
    private readonly databases: DatabaseRepository,
    private readonly runtime: DatabaseRuntime,
  ) {}

  /** The database must be saved already: if this fails, Start can try again. */
  async provision(database: Database, password: string): Promise<void> {
    database.provisionedIn(await this.runtime.provision(database, password));
    await this.databases.save(database);
  }
}
