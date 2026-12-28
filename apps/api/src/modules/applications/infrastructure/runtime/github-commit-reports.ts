import { publishDeployStatus, reportDeployOutcome, upsertPreviewComment } from "./github-status";

import type { CommitReports } from "@/modules/applications/domain/commit-reports";

export const githubCommitReports: CommitReports = {
  queued: (deploymentId, description) =>
    void publishDeployStatus(deploymentId, "pending", { description }),
  building: (deploymentId, sha) =>
    void publishDeployStatus(deploymentId, "pending", { description: "Building", sha }),
  finished: ({ deploymentId, applicationId }, outcome, description, commitHash) =>
    void reportDeployOutcome(deploymentId, applicationId, outcome, {
      description,
      sha: commitHash ?? "latest",
    }),
  closed: (deploymentId, outcome, description, sha) =>
    void publishDeployStatus(deploymentId, outcome, { description, sha }),
  previewDeploying: (previewId, commitHash) =>
    void upsertPreviewComment(previewId, "deploying", commitHash),
  previewRemoved: (previewId) => upsertPreviewComment(previewId, "removed"),
};
