/** A configuration file the stack needs on disk, relative to its directory. */
export interface StackMount {
  filePath: string;
  content: string;
}

export interface StackState {
  id: string;
  projectId: string;
  name: string;
  sourceType: string;
  templateId: string | null;
  templateVersion: string | null;
  /** As its author wrote it: labels and networks are added at deploy time. */
  composeFile: string;
  /** Sealed: see `SecretBox`. */
  envVars: string | null;
  mounts: StackMount[] | null;
  serverId: string | null;
  status: string;
  statusPageVisible: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewStack {
  projectId: string;
  name: string;
  composeFile: string;
  serverId?: string | null;
}

export interface TemplateSource {
  templateId: string;
  templateVersion: string;
  sealedEnvironment: string;
  mounts: StackMount[];
}

/** Without what it is made of: all three may hold credentials. */
export type PublicStack = Omit<StackState, "composeFile" | "envVars" | "mounts">;

/** A `docker-compose.yml` deployed as a unit. */
export class Stack {
  constructor(private state: StackState) {}

  static create(input: NewStack, template?: TemplateSource): Stack {
    const now = new Date();
    return new Stack({
      id: crypto.randomUUID(),
      projectId: input.projectId,
      name: input.name,
      sourceType: template ? "template" : "raw",
      templateId: template?.templateId ?? null,
      templateVersion: template?.templateVersion ?? null,
      composeFile: input.composeFile,
      envVars: template?.sealedEnvironment ?? null,
      mounts: template?.mounts.length ? template.mounts : null,
      serverId: input.serverId ?? null,
      status: "idle",
      statusPageVisible: false,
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

  get serverId(): string | null {
    return this.state.serverId;
  }

  get composeFile(): string {
    return this.state.composeFile;
  }

  /** Takes effect on the next deployment. */
  replaceComposeFile(composeFile: string): void {
    this.change({ composeFile });
  }

  /** Takes effect on the next deployment. */
  replaceEnvironment(sealed: string): void {
    this.change({ envVars: sealed });
  }

  changeStatus(status: "running" | "stopped" | "error"): void {
    this.change({ status });
  }

  toState(): StackState {
    return { ...this.state };
  }

  toPublic(): PublicStack {
    const { composeFile: _file, envVars: _env, mounts: _mounts, ...rest } = this.state;
    return rest;
  }

  private change(changes: Partial<StackState>): void {
    this.state = { ...this.state, ...changes, updatedAt: new Date() };
  }
}
