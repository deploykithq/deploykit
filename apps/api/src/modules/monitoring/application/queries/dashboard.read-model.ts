/** What `GetDashboardHandler` has to know of a project to sum it up. */
export interface DashboardProject {
  applications: { status: string }[];
  databases: { status: string }[];
}

/**
 * Port: what the dashboard shows. `projectIds` limits it to those projects;
 * null does not. Each adapter picks the shape of its views.
 */
export interface DashboardReadModel<
  TProject extends DashboardProject,
  TServer extends { status: string },
  TDeployment,
  TActivity,
> {
  projects(projectIds: string[] | null): Promise<TProject[]>;
  /** The last few. With `projectIds`, of applications only. */
  recentDeployments(projectIds: string[] | null): Promise<TDeployment[]>;
  countDeployments(projectIds: string[] | null, since: Date): Promise<number>;
  servers(): Promise<TServer[]>;
  recentActivity(): Promise<TActivity[]>;
  countOpenAlerts(): Promise<number>;
}
