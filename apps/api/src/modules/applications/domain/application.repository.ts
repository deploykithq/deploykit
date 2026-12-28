import type { Application } from "./application.entity";

export interface ApplicationRepository {
  findById(id: string): Promise<Application | null>;
  /** The pull request previews made from an application. */
  findPreviewsOf(parentId: string): Promise<Application[]>;
  /** The running ones that scale by themselves. */
  findAutoscaled(): Promise<Application[]>;
  /**
   * Inserts a new application, or writes what changed since it was loaded.
   * Throws if a loaded application was deleted in the meantime.
   */
  save(application: Application): Promise<void>;
  /** Also deletes its domains and deployments. */
  delete(id: string): Promise<void>;
}
