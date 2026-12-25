import type { ProjectAccess } from "../../../shared/domain/project-access";
import type { ProjectRole } from "../../../shared/domain/project-role";

/** Port: what a user may do with an application, by its project. */
export interface ApplicationAccess extends Pick<ProjectAccess, "roleIn"> {
  /** Null without access or without such an application. A global admin is always admin. */
  roleOn(user: { id: string; role: string }, applicationId: string): Promise<ProjectRole | null>;
}
