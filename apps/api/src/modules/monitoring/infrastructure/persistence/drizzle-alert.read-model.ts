import { and, desc, eq, isNull } from "drizzle-orm";

import { alertEvents, alertRules } from "../../../../db/schema/index";
import { isServiceOf } from "./services-of";

import type { DB } from "../../../../db/index";
import type { AlertEventT } from "../../../../db/schema/index";
import type { AlertReadModel, AlertTotals } from "../../application/queries/alert.read-model";

export class DrizzleAlertReadModel implements AlertReadModel<AlertEventT> {
  constructor(private readonly db: DB) {}

  recent(
    { serviceId, onlyOpen }: { serviceId?: string; onlyOpen?: boolean },
    projectIds: string[] | null,
    limit: number,
  ): Promise<AlertEventT[]> {
    return this.db.query.alertEvents.findMany({
      where: and(
        serviceId ? eq(alertEvents.serviceId, serviceId) : undefined,
        onlyOpen ? isNull(alertEvents.resolvedAt) : undefined,
        isServiceOf(this.db, alertEvents.serviceId, projectIds),
      ),
      orderBy: [desc(alertEvents.createdAt)],
      limit,
    });
  }

  async totals(projectIds: string[] | null): Promise<AlertTotals> {
    const events = isServiceOf(this.db, alertEvents.serviceId, projectIds);
    const rules = isServiceOf(this.db, alertRules.serviceId, projectIds);
    const [openAlerts, totalEvents, activeRules] = await Promise.all([
      this.db.$count(alertEvents, and(isNull(alertEvents.resolvedAt), events)),
      this.db.$count(alertEvents, events),
      this.db.$count(alertRules, and(eq(alertRules.enabled, true), rules)),
    ]);
    return { openAlerts, totalEvents, activeRules };
  }
}
