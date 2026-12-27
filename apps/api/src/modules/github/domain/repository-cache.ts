/** Port: the lists of repositories kept from GitHub for a while. */
export interface RepositoryCache {
  forget(installationId: number): Promise<void>;
}
