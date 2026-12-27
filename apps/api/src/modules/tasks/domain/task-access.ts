import type { ProjectRole } from "../../../shared/domain/project-role";
import type { TaskTarget } from "./task-target";

/** Port: what a user may do with a service, by its project. */
export interface TaskAccess {
  /**
   * Null without access or without such a service. A global admin is always
   * admin, even of a service that does not exist.
   */
  roleOn(user: { id: string; role: string }, target: TaskTarget): Promise<ProjectRole | null>;
}
