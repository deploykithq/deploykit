import { and, desc, eq, gte, inArray, isNull } from "drizzle-orm";

import {
  alertEvents,
  applications,
  auditLogs,
  deployments,
  projects,
  servers,
} from "../../../../db/schema/index";

import type { SQL } from "drizzle-orm";
import type { DB } from "../../../../db/index";
import type { DashboardReadModel } from "../../application/queries/dashboard.read-model";

const projectsFrom = (db: DB, where?: SQL) =>
  db.query.projects.findMany({
    where,
    with: {
      applications: {
        columns: {
          id: true,
          name: true,
          status: true,
          containerId: true,
          branch: true,
          updatedAt: true,
        },
      },
      databases: { columns: { id: true, name: true, status: true, type: true } },
    },
    orderBy: [desc(projects.updatedAt)],
  });

const deploymentsFrom = (db: DB, where?: SQL) =>
  db.query.deployments.findMany({
    where,
    with: { application: { columns: { id: true, name: true, projectId: true } } },
    orderBy: [desc(deployments.createdAt)],
    limit: 12,
  });

const serversFrom = (db: DB) =>
  db.query.servers.findMany({
    columns: {
      id: true,
      name: true,
      host: true,
      status: true,
      isLocal: true,
      totalCpu: true,
      totalMemory: true,
      totalDisk: true,
      dockerVersion: true,
      lastHealthCheck: true,
    },
    orderBy: [desc(servers.createdAt)],
  });

const activityFrom = (db: DB) =>
  db.query.auditLogs.findMany({
    orderBy: [desc(auditLogs.createdAt)],
    limit: 20,
    columns: {
      id: true,
      userEmail: true,
      action: true,
      resourceType: true,
      resourceName: true,
      createdAt: true,
    },
  });

type RowOf<T extends (...args: never[]) => Promise<unknown[]>> = Awaited<ReturnType<T>>[number];
type Project = RowOf<typeof projectsFrom>;
type Deployment = RowOf<typeof deploymentsFrom>;
type ServerView = RowOf<typeof serversFrom>;
type Activity = RowOf<typeof activityFrom>;

export class DrizzleDashboardReadModel implements DashboardReadModel<
  Project,
  ServerView,
  Deployment,
  Activity
> {
  constructor(private readonly db: DB) {}

  projects(projectIds: string[] | null): Promise<Project[]> {
    return projectsFrom(this.db, projectIds ? inArray(projects.id, projectIds) : undefined);
  }

  recentDeployments(projectIds: string[] | null): Promise<Deployment[]> {
    return deploymentsFrom(this.db, this.deployedIn(projectIds));
  }

  countDeployments(projectIds: string[] | null, since: Date): Promise<number> {
    return this.db.$count(
      deployments,
      and(this.deployedIn(projectIds), gte(deployments.createdAt, since)),
    );
  }

  servers(): Promise<ServerView[]> {
    return serversFrom(this.db);
  }

  recentActivity(): Promise<Activity[]> {
    return activityFrom(this.db);
  }

  countOpenAlerts(): Promise<number> {
    return this.db.$count(alertEvents, isNull(alertEvents.resolvedAt));
  }

  private deployedIn(projectIds: string[] | null): SQL | undefined {
    if (!projectIds) return undefined;
    const ids = this.db
      .select({ id: applications.id })
      .from(applications)
      .where(inArray(applications.projectId, projectIds));
    return inArray(deployments.applicationId, ids);
  }
}
