/** What other modules may use of this one. */
export {
  asInstallation,
  getInstallationByGithubId,
  getInstallationById,
  getInstallationToken,
  installationCanAccessRepo,
  resolveRepoFullName,
} from "./infrastructure/runtime/github-app";
export { installationFrom } from "./infrastructure/runtime/github-json";

export type { FollowInstallationsHandler } from "./application/commands/follow-installations.handler";
