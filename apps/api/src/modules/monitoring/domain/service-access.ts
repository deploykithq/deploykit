import type { ProjectRole } from "../../../shared/domain/project-role";

/** Port: what a user may do with a service, by its project. */
export interface ServiceAccess {
  /** Null without access, or if there is no such service: even for a global admin. */
  roleOn(user: { id: string; role: string }, serviceId: string): Promise<ProjectRole | null>;
}
