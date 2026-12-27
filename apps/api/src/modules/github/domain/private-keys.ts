/** Port: reads private keys as people paste them. */
export interface PrivateKeys {
  /** Tidied up. Refuses with BAD_REQUEST what is not a PEM private key. */
  read(pasted: string): string;
}
