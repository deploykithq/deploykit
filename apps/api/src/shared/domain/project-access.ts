import type { ProjectRole } from "./project-role";

/** Port: what a user may do in which projects. */
export interface ProjectAccess {
  /** The user's effective role in the project, or null without access. */
  roleIn(user: { id: string; role: string }, projectId: string): Promise<ProjectRole | null>;
  /** Projects the user is a member of. Empty for a global admin, who sees them all. */
  memberProjectIds(user: { id: string }): Promise<string[]>;
}
