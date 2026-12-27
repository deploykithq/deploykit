import { publishDeployStatus, upsertPreviewComment } from "../../../../services/github-status";

import type { CommitReports } from "../../domain/commit-reports";

export const githubCommitReports: CommitReports = {
  queued: (deploymentId, description) =>
    void publishDeployStatus(deploymentId, "pending", { description }),
  previewDeploying: (previewId, commitHash) =>
    void upsertPreviewComment(previewId, "deploying", commitHash),
  previewRemoved: (previewId) => upsertPreviewComment(previewId, "removed"),
};
