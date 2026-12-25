import type { ConnectedRepository } from "./application.entity";

export interface GithubInstallation {
  /** Null if the installation has no access to it. Throws if GitHub cannot be asked. */
  findRepository(repoId: number): Promise<ConnectedRepository | null>;
}

/** Port: the installations of the instance's GitHub Apps. */
export interface GithubConnections {
  findInstallation(id: string): Promise<GithubInstallation | null>;
}
