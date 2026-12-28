/**
 * Port: projects as clients see them. A query changes nothing, so it reads a
 * view directly instead of rebuilding entities.
 *
 * The views carry every column of a project's services, which this layer has
 * no use for: their shape is the adapter's, hence the type parameters. They
 * must never contain a secret, not even encrypted.
 */
export interface ProjectReadModel<TSummary, TDetail> {
  /** Newest first. */
  listAll(): Promise<TSummary[]>;
  /** Newest first. */
  listByIds(ids: string[]): Promise<TSummary[]>;
  findDetail(id: string): Promise<TDetail | null>;
}
