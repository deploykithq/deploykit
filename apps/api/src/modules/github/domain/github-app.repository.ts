import type { GithubApp } from "./github-app";

/** Port: where the instance's Apps are kept. */
export interface GithubAppRepository {
  /** Oldest first. */
  list(): Promise<GithubApp[]>;
  findById(id: string): Promise<GithubApp | null>;
  findByAppId(appId: number): Promise<GithubApp | null>;
  /** How many applications deploy through its installations. */
  countApplications(id: string): Promise<number>;
  add(app: GithubApp): Promise<void>;
  /** Also deletes its installations; applications stay, disconnected. */
  delete(id: string): Promise<void>;
}
