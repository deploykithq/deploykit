/**
 * Port: servers and SSH keys as clients see them, newest first. Each adapter
 * picks the shape of its views; none holds a private key.
 */
export interface ServerReadModel<TSummary, TDetail, TKey> {
  /** With what runs on each, of these projects or else of all. */
  list(projectIds?: string[]): Promise<TSummary[]>;
  find(serverId: string): Promise<TDetail | null>;
  listKeys(): Promise<TKey[]>;
  findKey(keyId: string): Promise<TKey | null>;
}
