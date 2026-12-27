/**
 * Port: servers and SSH keys as clients see them, newest first. Each adapter
 * picks the shape of its views; none holds a private key.
 */
export interface ServerReadModel<TSummary, TDetail, TKey> {
  list(): Promise<TSummary[]>;
  find(serverId: string): Promise<TDetail | null>;
  listKeys(): Promise<TKey[]>;
  findKey(keyId: string): Promise<TKey | null>;
}
