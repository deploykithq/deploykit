import { Database } from "../../../../src/modules/databases/domain/database.entity";

import type { ProjectRole } from "../../../../src/shared/domain/project-role";
import type { BackupScheduler } from "../../../../src/modules/databases/domain/backups";
import type { DatabaseAccess } from "../../../../src/modules/databases/domain/database-access";
import type { DatabaseEngines } from "../../../../src/modules/databases/domain/database-engines";
import type { DatabaseRuntime } from "../../../../src/modules/databases/domain/database-runtime";
import type { DatabaseState } from "../../../../src/modules/databases/domain/database.entity";
import type { DatabaseRepository } from "../../../../src/modules/databases/domain/database.repository";
import type { PasswordVault } from "../../../../src/modules/databases/domain/password-vault";

/** The module's ports without a database, Docker or Redis, for unit tests. */

export class InMemoryDatabaseRepository implements DatabaseRepository {
  readonly rows = new Map<string, DatabaseState>();

  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? new Database(row) : null;
  }

  async save(database: Database) {
    this.rows.set(database.id, database.toState());
  }

  async delete(id: string) {
    this.rows.delete(id);
  }
}

/** Everyone has the same role on every database. */
export class FixedDatabaseAccess implements DatabaseAccess {
  constructor(private readonly role: ProjectRole | null) {}

  async roleIn() {
    return this.role;
  }

  async roleOn() {
    return this.role;
  }
}

/** Remembers what it was asked. Set `error` to make every call fail. */
export class RecordingDatabaseRuntime implements DatabaseRuntime {
  readonly calls: string[] = [];
  error: Error | null = null;

  async provision(database: Database, password: string) {
    this.record(`provision ${database.containerName} ${password}`);
    return "container";
  }

  async start(_serverId: string | null, containerId: string) {
    this.record(`start ${containerId}`);
  }

  async stop(_serverId: string | null, containerId: string) {
    this.record(`stop ${containerId}`);
  }

  async remove(_serverId: string | null, containerId: string) {
    this.record(`remove ${containerId}`);
  }

  async stats() {
    this.record("stats");
    return null;
  }

  private record(call: string) {
    this.calls.push(call);
    if (this.error) throw this.error;
  }
}

export class RecordingBackupScheduler implements BackupScheduler {
  readonly calls: string[] = [];

  async runNow(databaseId: string) {
    this.calls.push(`run ${databaseId}`);
  }

  async sync(database: Database) {
    this.calls.push(`sync ${database.id}`);
  }

  async remove(databaseId: string) {
    this.calls.push(`remove ${databaseId}`);
  }
}

/** Seals so that a test can read it. */
export const readableVault: PasswordVault = {
  generate: () => "generated",
  seal: (password) => `sealed(${password})`,
  open: (sealed) => sealed.slice("sealed(".length, -1),
};

export const fixedEngines: DatabaseEngines = {
  defaultsOf: () => ({ port: 5432, version: "16" }),
};
