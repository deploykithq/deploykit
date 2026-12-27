import type { SshKeyType } from "./ssh-key.entity";

export interface PublicHalf {
  type: SshKeyType;
  publicKey: string;
  fingerprint: string;
}

export interface KeyPair extends PublicHalf {
  privateKey: string;
}

/** Port: makes and reads SSH keys. */
export interface KeyMaker {
  generate(type: SshKeyType, comment: string): KeyPair;
  /** Refuses with BAD_REQUEST a key DeployKit could not connect with. */
  publicHalfOf(privateKey: string): PublicHalf;
}
