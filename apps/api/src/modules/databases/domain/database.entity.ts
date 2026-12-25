import { DomainError } from "../../../shared/domain/errors";

export type DatabaseType = "postgresql" | "mongodb" | "redis" | "mysql" | "mariadb";

export interface DatabaseState {
  id: string;
  projectId: string;
  name: string;
  type: DatabaseType;
  version: string | null;
  internalPort: number;
  dbUser: string | null;
  /** Sealed: see `PasswordVault`. */
  dbPassword: string | null;
  databaseName: string | null;
  containerId: string | null;
  status: string;
  serverId: string | null;
  /** MongoDB only. */
  replicaSet: boolean;
  backupEnabled: boolean;
  backupCron: string | null;
  /** In days. */
  backupRetention: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewDatabase {
  projectId: string;
  name: string;
  type: DatabaseType;
  version?: string;
  serverId?: string | null;
  replicaSet?: boolean;
}

export interface BackupConfig {
  backupEnabled: boolean;
  backupCron?: string;
  backupRetention?: number;
}

/** A database as clients see it: whether it has a password, not which. */
export type PublicDatabase = Omit<DatabaseState, "dbPassword"> & { hasPassword: boolean };

/** Every engine that has users gets this one. */
const USER = "admin";

/** Redis runs without credentials, on the internal network only. */
const hasCredentials = (type: DatabaseType): boolean => type !== "redis";

export class Database {
  constructor(private state: DatabaseState) {}

  static create(
    input: NewDatabase,
    engine: { port: number; version: string },
    sealedPassword: string,
  ): Database {
    const now = new Date();
    const credentials = hasCredentials(input.type);
    return new Database({
      id: crypto.randomUUID(),
      projectId: input.projectId,
      name: input.name,
      type: input.type,
      version: input.version || engine.version,
      internalPort: engine.port,
      dbUser: credentials ? USER : null,
      dbPassword: credentials ? sealedPassword : null,
      databaseName: credentials ? input.name : null,
      containerId: null,
      status: "idle",
      serverId: input.serverId ?? null,
      replicaSet: input.type === "mongodb" && !!input.replicaSet,
      backupEnabled: false,
      backupCron: null,
      backupRetention: 7,
      createdAt: now,
      updatedAt: now,
    });
  }

  get id(): string {
    return this.state.id;
  }

  get projectId(): string {
    return this.state.projectId;
  }

  get name(): string {
    return this.state.name;
  }

  get type(): DatabaseType {
    return this.state.type;
  }

  get serverId(): string | null {
    return this.state.serverId;
  }

  /** Null until it is provisioned. */
  get containerId(): string | null {
    return this.state.containerId;
  }

  /** Also its hostname, for whatever runs next to it. */
  get containerName(): string {
    return `dk-${this.state.name}`;
  }

  /** Null only if it needs none. */
  sealedPasswordToProvision(): string | null {
    if (hasCredentials(this.state.type) && !this.state.dbPassword) {
      throw new DomainError(
        "BAD_REQUEST",
        "This database has no stored password, so its container cannot be created.",
      );
    }
    return this.state.dbPassword;
  }

  provisionedIn(containerId: string): void {
    this.change({ containerId, status: "running" });
  }

  changeStatus(status: "running" | "stopped"): void {
    this.change({ status });
  }

  /** Changes only what it is given. */
  configureBackups(config: BackupConfig): void {
    this.change({
      backupEnabled: config.backupEnabled,
      backupCron: config.backupCron ?? this.state.backupCron,
      backupRetention: config.backupRetention ?? this.state.backupRetention,
    });
  }

  toState(): DatabaseState {
    return { ...this.state };
  }

  toPublic(): PublicDatabase {
    const { dbPassword, ...rest } = this.state;
    return { ...rest, hasPassword: !!dbPassword };
  }

  private change(changes: Partial<DatabaseState>): void {
    this.state = { ...this.state, ...changes, updatedAt: new Date() };
  }
}
