import type { GithubApp } from "./github-app";
import type { Installation, InstallationFacts } from "./installation";

/** What it takes to ask GitHub something as an App. The key is sealed. */
export type AppCredentials = Pick<GithubApp, "appId" | "privateKey" | "apiBaseUrl">;

export interface AppIdentity {
  slug: string;
  name: string;
  ownerLogin?: string;
  htmlUrl?: string;
  permissions: Record<string, string>;
  events: string[];
}

export interface Repository {
  id: number;
  fullName: string;
  name: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
}

/**
 * Port: GitHub itself. It rejects with a `DomainError` that says what GitHub
 * said: NOT_FOUND if that is what it was, BAD_REQUEST for the rest.
 */
export interface GithubApi {
  /** Also proves that the key is the App's. */
  identityOf(app: AppCredentials): Promise<AppIdentity>;
  /** Null if it is not an installation of this App. */
  installationOf(app: GithubApp, installationId: number): Promise<InstallationFacts | null>;
  installationsOf(app: GithubApp): Promise<InstallationFacts[]>;
  /** By name. An account with thousands gets the first ones. */
  repositoriesOf(installation: Installation): Promise<{ repos: Repository[]; truncated: boolean }>;
  branchesOf(installation: Installation, repoFullName: string): Promise<string[]>;
}
