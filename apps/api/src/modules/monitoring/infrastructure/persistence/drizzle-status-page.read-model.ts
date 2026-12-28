import { and, asc, eq, exists, gte, isNull, min, sql } from "drizzle-orm";

import { alertEvents, applications, metricSamples, projects } from "@/db/schema/index";

import type { DB } from "@/db/index";
import type {
  StatusPageApplication,
  StatusPageProject,
  StatusPageReadModel,
} from "@/modules/monitoring/application/queries/status-page.read-model";
import type { MeasuredHours } from "@/modules/monitoring/domain/status-page";

export class DrizzleStatusPageReadModel implements StatusPageReadModel {
  constructor(private readonly db: DB) {}

  async findProject(slug: string): Promise<StatusPageProject | null> {
    const project = await this.db.query.projects.findFirst({
      where: and(eq(projects.statusPageSlug, slug), eq(projects.statusPageEnabled, true)),
      columns: { id: true, name: true, statusPageTitle: true },
    });
    return project ? { id: project.id, title: project.statusPageTitle || project.name } : null;
  }

  async applicationsOf(projectId: string): Promise<StatusPageApplication[]> {
    const openAlert = this.db
      .select({ id: alertEvents.id })
      .from(alertEvents)
      .where(and(eq(alertEvents.serviceId, applications.id), isNull(alertEvents.resolvedAt)));
    const rows = await this.db
      .select({
        id: applications.id,
        name: applications.name,
        status: applications.status,
        hasOpenAlert: sql<boolean>`${exists(openAlert)}`,
      })
      .from(applications)
      .where(and(eq(applications.projectId, projectId), eq(applications.statusPageVisible, true)))
      .orderBy(asc(applications.name));
    return rows.map(({ status, ...app }) => ({ ...app, isRunning: status === "running" }));
  }

  /** From both resolutions: minutes are kept for two days, hours for longer. */
  async measuredHours(serviceId: string, since: Date): Promise<MeasuredHours> {
    const [row] = await this.db
      .select({
        hours: sql<number>`count(DISTINCT date_trunc('hour', ${metricSamples.bucket}))::int`,
        firstAt: min(metricSamples.bucket),
      })
      .from(metricSamples)
      .where(and(eq(metricSamples.serviceId, serviceId), gte(metricSamples.bucket, since)));
    return row!;
  }
}
