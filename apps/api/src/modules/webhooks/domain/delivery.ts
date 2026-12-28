/** The repository a delivery is about. */
export interface RepositoryRef {
  url: string;
  /** Only when a GitHub App of ours delivers it: our id of the installation... */
  installationId?: string;
  /** ...and GitHub's number for the repository, which a rename does not change. */
  repoId?: number;
}

export interface Commit {
  hash: string;
  message: string;
}

export interface Push {
  repository: RepositoryRef;
  branch: string;
  commit: Commit;
}

export interface PullRequest extends Push {
  number: number;
  /** Merged or not. */
  closed: boolean;
  /** As its site writes it: "PR #7", "MR !7". */
  label: string;
}

/** What the sender is told, and shows to whoever set the webhook up. */
export interface DeliveryResult {
  triggered: boolean;
  /** The first one, if several were. */
  applicationId?: string;
  message: string;
}
