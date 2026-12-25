import type { ProjectAccess } from "../../../shared/domain/project-access";
import type { ProjectRole } from "../../../shared/domain/project-role";

/** Port: what a user may do with a database, by its project. */
export interface DatabaseAccess extends Pick<ProjectAccess, "roleIn"> {
  /** Null without access or without such a database. A global admin is always admin. */
  roleOn(user: { id: string; role: string }, databaseId: string): Promise<ProjectRole | null>;
}
