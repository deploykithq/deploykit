/** What other modules may use of this one. */
export {
  asInstallation,
  getInstallationByGithubId,
  getInstallationById,
  getInstallationToken,
  installationCanAccessRepo,
  resolveRepoFullName,
} from "@/modules/github/infrastructure/runtime/github-app";
export { installationFrom } from "@/modules/github/infrastructure/runtime/github-json";

export type { FollowInstallationsHandler } from "@/modules/github/application/commands/follow-installations.handler";
