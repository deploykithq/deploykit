import type { Project } from "./project.entity";

export interface ProjectRepository {
  findById(id: string): Promise<Project | null>;
  findByStatusPageSlug(slug: string): Promise<Project | null>;
  /**
   * Inserts a new project, or writes what changed since it was loaded.
   * Throws if a loaded project was deleted in the meantime.
   */
  save(project: Project): Promise<void>;
  /** Also deletes every row the project owns. */
  delete(id: string): Promise<void>;
}
