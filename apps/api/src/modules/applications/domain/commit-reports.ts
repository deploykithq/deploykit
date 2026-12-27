/** Port: tells GitHub how a commit is doing. Never fails, nor holds a deployment up. */
export interface CommitReports {
  queued(deploymentId: string, description: string): void;
  building(deploymentId: string, commitHash: string): void;
  /** On the pull request too, for a preview. A null commit was never known. */
  finished(
    deployment: { deploymentId: string; applicationId: string },
    outcome: "success" | "failure",
    description: string,
    commitHash: string | null,
  ): void;
  /** A commit that was queued, but was not the one deployed: it would wait forever. */
  closed(
    deploymentId: string,
    outcome: "success" | "failure",
    description: string,
    commitHash: string,
  ): void;
  /** On the pull request the preview belongs to. */
  previewDeploying(previewId: string, commitHash: string): void;
  /** Resolves once told: a deleted preview could not be told about. */
  previewRemoved(previewId: string): Promise<void>;
}
