import { DomainError } from "../../../shared/domain/errors";

export type ServerStatus = "connected" | "disconnected" | "error";

export interface ServerState {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  sshKeyId: string | null;
  /** The one DeployKit runs on, reached without SSH. */
  isLocal: boolean;
  status: string;
  lastHealthCheck: Date | null;
  dockerVersion: string | null;
  totalCpu: number | null;
  totalMemory: number | null;
  totalDisk: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewServer {
  name: string;
  host: string;
  port: number;
  username: string;
  sshKeyId: string;
}

export type ServerChanges = Partial<NewServer>;

/** What a health check found out. What it could not is left out. */
export interface ServerHealth {
  status: ServerStatus;
  dockerInstalled: boolean;
  dockerVersion?: string;
  containers?: number;
  images?: number;
  cpuCores?: number;
  totalMemory?: number;
  totalDisk?: number;
  os?: string;
  error?: string;
}

const NEVER_CHECKED = {
  lastHealthCheck: null,
  dockerVersion: null,
  totalCpu: null,
  totalMemory: null,
  totalDisk: null,
};

/** A Docker host to deploy to. */
export class Server {
  constructor(private state: ServerState) {}

  static remote(input: NewServer): Server {
    return Server.create({ ...input, isLocal: false, status: "disconnected" });
  }

  static local(): Server {
    return Server.create({
      name: "Local Server",
      host: "localhost",
      port: 22,
      username: "root",
      sshKeyId: null,
      isLocal: true,
      status: "connected",
    });
  }

  private static create(
    input: Omit<ServerState, "id" | "createdAt" | "updatedAt" | keyof typeof NEVER_CHECKED>,
  ): Server {
    const now = new Date();
    return new Server({
      ...NEVER_CHECKED,
      ...input,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    });
  }

  get id(): string {
    return this.state.id;
  }

  get name(): string {
    return this.state.name;
  }

  get isLocal(): boolean {
    return this.state.isLocal;
  }

  /** What is left undefined stays as it is. */
  configure(changes: ServerChanges): void {
    const given = Object.entries(changes).filter(([, value]) => value !== undefined);
    this.change(Object.fromEntries(given));
  }

  recordHealth(health: ServerHealth): void {
    const { status } = health;
    const lastHealthCheck = new Date();
    if (this.isLocal) {
      this.change(status === "connected" ? { status, lastHealthCheck } : { status });
    } else if (status === "error") {
      // Out of reach: what was known of it still holds.
      this.change({ status, lastHealthCheck });
    } else {
      this.change({
        status,
        lastHealthCheck,
        dockerVersion: health.dockerVersion || null,
        totalCpu: health.cpuCores || null,
        totalMemory: health.totalMemory || null,
        totalDisk: health.totalDisk || null,
      });
    }
  }

  /**
   * What loses its server is taken to be on the local one: it would be deployed
   * there next time, and nothing could reach what still runs on this one.
   */
  assertCanDelete(deployed: number): void {
    if (!this.isLocal && deployed > 0) {
      const what = deployed === 1 ? "1 service is" : `${deployed} services are`;
      throw new DomainError(
        "CONFLICT",
        `${what} still deployed to "${this.name}". Delete or move them first.`,
      );
    }
  }

  assertCanInstallDocker(): void {
    if (this.isLocal) {
      throw new DomainError("BAD_REQUEST", "Cannot install Docker on local server from here");
    }
  }

  recordDockerInstalled(version?: string): void {
    this.change({
      status: "connected",
      dockerVersion: version || null,
      lastHealthCheck: new Date(),
    });
  }

  toState(): ServerState {
    return { ...this.state };
  }

  private change(changes: Partial<ServerState>): void {
    this.state = { ...this.state, ...changes, updatedAt: new Date() };
  }
}
