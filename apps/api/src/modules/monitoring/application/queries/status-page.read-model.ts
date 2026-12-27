import type { MeasuredHours } from "@/modules/monitoring/domain/status-page";

export interface StatusPageProject {
  id: string;
  title: string;
}

export interface StatusPageApplication {
  id: string;
  name: string;
  isRunning: boolean;
  hasOpenAlert: boolean;
}

/** Port: what a status page may tell. Nothing else must leave through it. */
export interface StatusPageReadModel {
  /** Null unless the project publishes its page. */
  findProject(slug: string): Promise<StatusPageProject | null>;
  /** Those the project chose to show, by name. */
  applicationsOf(projectId: string): Promise<StatusPageApplication[]>;
  measuredHours(serviceId: string, since: Date): Promise<MeasuredHours>;
}
