import type { Database } from "./database.entity";

export interface DatabaseRepository {
  findById(id: string): Promise<Database | null>;
  /**
   * Inserts a new database, or writes what changed since it was loaded.
   * Throws if a loaded database was deleted in the meantime.
   */
  save(database: Database): Promise<void>;
  delete(id: string): Promise<void>;
}
