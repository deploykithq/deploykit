/** What `GetGameServerHandler` has to know of a detail to hide its secrets. */
export interface GameServerDetail {
  config: Record<string, string>;
  /** Sealed: see `SecretBox`. */
  secretConfig: string | null;
  ports: { name: string; protocol: "tcp" | "udp"; hostPort: number }[];
}

/**
 * Port: servers as clients see them. Each adapter picks the shape of its
 * views; summaries hold no secret, not even sealed.
 */
export interface GameServerReadModel<TSummary, TDetail extends GameServerDetail> {
  listByProject(projectId: string): Promise<TSummary[]>;
  find(serverId: string): Promise<TDetail | null>;
}
