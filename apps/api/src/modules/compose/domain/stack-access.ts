import type { ProjectAccess } from "../../../shared/domain/project-access";
import type { ProjectRole } from "../../../shared/domain/project-role";

/** Port: what a user may do with a stack, by its project. */
export interface StackAccess extends ProjectAccess {
  /**
   * Null without access or without such a stack. A global admin is always
   * admin, even of a stack that does not exist.
   */
  roleOn(user: { id: string; role: string }, stackId: string): Promise<ProjectRole | null>;
}
