/**
 * Project-level authorization, as the routers outside a module use it. The
 * rules live in `shared/domain/project-role.ts` and the lookups in
 * `modules/projects/infrastructure/persistence/drizzle-project-access.ts`.
 *
 * Import that file here, never `projects.module.ts`: it builds the routers,
 * which would close an import cycle through this file.
 */
export {
  canView,
  canOperate,
  isAdmin,
  canViewSecrets,
} from "../shared/domain/project-role";
export {
  getProjectRole,
  getProjectRoleByAppId,
  getProjectRoleByDbId,
  getProjectRoleByComposeId,
  getProjectRoleByGameServerId,
  getAccessibleProjectIds,
} from "../modules/projects/infrastructure/persistence/drizzle-project-access";
