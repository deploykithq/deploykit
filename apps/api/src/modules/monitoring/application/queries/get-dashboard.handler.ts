import { isGlobalAdmin } from "../../../../shared/domain/project-role";

import type { Actor } from "../../../../shared/application/actor";
import type { ProjectAccess } from "../../../../shared/domain/project-access";
import type { DashboardProject, DashboardReadModel } from "./dashboard.read-model";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DashboardStats {
  projects: number;
  applications: number;
  appsRunning: number;
  appsError: number;
  appsBuilding: number;
  databases: number;
  dbsRunning: number;
  servers: number;
  serversConnected: number;
  openAlerts: number;
  deploys24h: number;
  deploys7d: number;
}

export interface Dashboard<TProject, TServer, TDeployment, TActivity> {
  stats: DashboardStats;
  projects: TProject[];
  servers: TServer[];
  recentDeploys: TDeployment[];
  recentActivity: TActivity[];
}

const countIn = (items: { status: string }[], ...statuses: string[]): number =>
  items.filter((item) => statuses.includes(item.status)).length;

/**
 * Everything at once. Only admins are shown the servers, the alerts and what
 * others do; the rest see their projects.
 */
export class GetDashboardHandler<
  TProject extends DashboardProject,
  TServer extends { status: string },
  TDeployment,
  TActivity,
> {
  constructor(
    private readonly access: ProjectAccess,
    private readonly views: DashboardReadModel<TProject, TServer, TDeployment, TActivity>,
  ) {}

  async execute({ user }: Actor): Promise<Dashboard<TProject, TServer, TDeployment, TActivity>> {
    const isAdmin = isGlobalAdmin(user);
    const scope = isAdmin ? null : await this.access.memberProjectIds(user);
    const now = Date.now();
    const { views } = this;

    const [projects, recentDeploys, deploys24h, deploys7d, servers, recentActivity, openAlerts] =
      await Promise.all([
        views.projects(scope),
        views.recentDeployments(scope),
        views.countDeployments(scope, new Date(now - DAY_MS)),
        views.countDeployments(scope, new Date(now - 7 * DAY_MS)),
        isAdmin ? views.servers() : [],
        isAdmin ? views.recentActivity() : [],
        isAdmin ? views.countOpenAlerts() : 0,
      ]);
    const applications = projects.flatMap((project) => project.applications);
    const databases = projects.flatMap((project) => project.databases);

    return {
      stats: {
        projects: projects.length,
        applications: applications.length,
        appsRunning: countIn(applications, "running"),
        appsError: countIn(applications, "error", "stopped"),
        appsBuilding: countIn(applications, "building", "deploying"),
        databases: databases.length,
        dbsRunning: countIn(databases, "running"),
        servers: servers.length,
        serversConnected: countIn(servers, "connected"),
        openAlerts,
        deploys24h,
        deploys7d,
      },
      projects,
      servers,
      recentDeploys,
      recentActivity,
    };
  }
}
