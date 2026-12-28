import type { SshKey } from "./ssh-key.entity";

/** Port: where SSH keys are kept. */
export interface SshKeyRepository {
  findById(id: string): Promise<SshKey | null>;
  /** Names of the servers reached with it. */
  serversUsing(id: string): Promise<string[]>;
  save(key: SshKey): Promise<void>;
  delete(id: string): Promise<void>;
}
