export type SshKeyType = "rsa" | "ed25519";

export interface SshKeyState {
  id: string;
  name: string;
  description: string | null;
  type: string;
  publicKey: string;
  /** Sealed: see `SecretBox`. */
  privateKey: string;
  fingerprint: string;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PublicSshKey = Omit<SshKeyState, "privateKey">;

export interface NewSshKey {
  name: string;
  description?: string;
  type: SshKeyType;
  publicKey: string;
  /** Sealed. */
  privateKey: string;
  fingerprint: string;
  createdBy: string;
}

export interface SshKeyChanges {
  name?: string;
  description?: string;
}

/** A key that servers are reached with. Its material never changes. */
export class SshKey {
  constructor(private state: SshKeyState) {}

  static create({ description, ...input }: NewSshKey): SshKey {
    const now = new Date();
    return new SshKey({
      ...input,
      id: crypto.randomUUID(),
      description: description ?? null,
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

  get type(): string {
    return this.state.type;
  }

  get fingerprint(): string {
    return this.state.fingerprint;
  }

  /** What is left undefined stays as it is. */
  describe(changes: SshKeyChanges): void {
    const given = Object.entries(changes).filter(([, value]) => value !== undefined);
    this.state = { ...this.state, ...Object.fromEntries(given), updatedAt: new Date() };
  }

  toState(): SshKeyState {
    return { ...this.state };
  }

  /** The private half must never leave the API once stored. */
  toPublic(): PublicSshKey {
    const { privateKey: _, ...rest } = this.state;
    return rest;
  }
}
