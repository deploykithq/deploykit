import type { Commit } from "./delivery";

/** Port: what webhooks do to applications. */
export interface Deployer {
  deploy(applicationId: string, commit: Commit): Promise<void>;
  /** Makes the preview, or deploys it again. */
  openPreview(
    applicationId: string,
    pullRequest: { number: number; branch: string; commit: Commit },
  ): Promise<void>;
  closePreview(applicationId: string, number: number): Promise<void>;
}
