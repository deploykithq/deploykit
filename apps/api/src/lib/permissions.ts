/**
 * Project-level authorization, as every router outside the projects module
 * uses it. The rules live in `modules/projects/domain/project-role.ts` and the
 * lookups in `modules/projects/infrastructure/persistence/drizzle-project-access.ts`.
 *
 * Import those files here, never `projects.module.ts`: it builds the routers,
 * which would close an import cycle through this file.
 */
export {
  canView,
  canOperate,
  isAdmin,
  canViewSecrets,
} from "../modules/projects/domain/project-role";
export {
  getProjectRole,
  getProjectRoleByAppId,
  getProjectRoleByDbId,
  getProjectRoleByComposeId,
  getProjectRoleByGameServerId,
  getAccessibleProjectIds,
} from "../modules/projects/infrastructure/persistence/drizzle-project-access";
