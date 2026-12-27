import { eq } from "drizzle-orm";

import { databases } from "@/db/schema/index";
import { changedFields } from "@/shared/infrastructure/changed-fields";
import { Database } from "@/modules/databases/domain/database.entity";

import type { DB } from "@/db/index";
import type { DatabaseT } from "@/db/schema/index";
import type { DatabaseType } from "@/modules/databases/domain/database.entity";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";

export class DrizzleDatabaseRepository implements DatabaseRepository {
  /** Each database's row as last read or written, so `save` writes only changes. */
  private readonly stored = new WeakMap<Database, DatabaseT>();

  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<Database | null> {
    const row = await this.db.query.databases.findFirst({ where: eq(databases.id, id) });
    return row ? this.toDomain(row) : null;
  }

  async save(database: Database): Promise<void> {
    const row = this.toOrm(database);
    const before = this.stored.get(database);
    if (before) {
      const updated = await this.db
        .update(databases)
        .set(changedFields(before, row))
        .where(eq(databases.id, database.id))
        .returning({ id: databases.id });
      if (updated.length === 0) throw new Error(`Database ${database.id} does not exist`);
    } else {
      await this.db.insert(databases).values(row);
    }
    this.stored.set(database, row);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(databases).where(eq(databases.id, id));
  }

  private toDomain(row: DatabaseT): Database {
    const database = new Database({ ...row, type: row.type as DatabaseType });
    this.stored.set(database, this.toOrm(database));
    return database;
  }

  /** Same names on both sides. A column the entity lacks is a type error here. */
  private toOrm(database: Database): DatabaseT {
    return database.toState();
  }
}
