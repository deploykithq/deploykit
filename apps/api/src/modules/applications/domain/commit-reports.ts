/** Port: tells GitHub how a commit is doing. Never fails, nor holds a deployment up. */
export interface CommitReports {
  queued(deploymentId: string, description: string): void;
  /** On the pull request the preview belongs to. */
  previewDeploying(previewId: string, commitHash: string): void;
  /** Resolves once told: a deleted preview could not be told about. */
  previewRemoved(previewId: string): Promise<void>;
}
