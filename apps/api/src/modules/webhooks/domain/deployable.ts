import type { RepositoryRef } from "./delivery";

/** What a webhook has to know of an application. */
export interface Deployable {
  id: string;
  repositoryUrl: string | null;
  /** Set if it is connected through a GitHub App. */
  githubInstallationId: string | null;
  githubRepoId: number | null;
  /** Sealed. Its own token, which it takes instead of the instance's. */
  webhookSecret: string | null;
}

/** Without what may differ between two URLs of one repository. */
export const normalizeRepoUrl = (url: string): string =>
  url
    .replace(/\.git$/, "")
    .replace(/\/$/, "")
    .toLowerCase();

export const hasUrl = (app: Deployable, url: string): boolean =>
  !!app.repositoryUrl && normalizeRepoUrl(app.repositoryUrl) === normalizeRepoUrl(url);

/**
 * A connected application goes by the ids of its installation and repository,
 * and never by URL. Were it to match both ways, a repository webhook left from
 * before it was connected would deploy it twice.
 */
export const isDeployedFrom = (app: Deployable, repository: RepositoryRef): boolean => {
  if (!app.githubInstallationId) return hasUrl(app, repository.url);
  return (
    !!repository.installationId &&
    app.githubInstallationId === repository.installationId &&
    !!repository.repoId &&
    app.githubRepoId === repository.repoId
  );
};
