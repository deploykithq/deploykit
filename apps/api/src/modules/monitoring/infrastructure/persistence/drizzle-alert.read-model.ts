import { and, desc, eq, isNull } from "drizzle-orm";

import { alertEvents, alertRules } from "../../../../db/schema/index";

import type { DB } from "../../../../db/index";
import type { AlertEventT } from "../../../../db/schema/index";
import type { AlertReadModel, AlertTotals } from "../../application/queries/alert.read-model";

export class DrizzleAlertReadModel implements AlertReadModel<AlertEventT> {
  constructor(private readonly db: DB) {}

  recent(
    { serviceId, onlyOpen }: { serviceId?: string; onlyOpen?: boolean },
    limit: number,
  ): Promise<AlertEventT[]> {
    return this.db.query.alertEvents.findMany({
      where: and(
        serviceId ? eq(alertEvents.serviceId, serviceId) : undefined,
        onlyOpen ? isNull(alertEvents.resolvedAt) : undefined,
      ),
      orderBy: [desc(alertEvents.createdAt)],
      limit,
    });
  }

  async totals(): Promise<AlertTotals> {
    const [openAlerts, totalEvents, activeRules] = await Promise.all([
      this.db.$count(alertEvents, isNull(alertEvents.resolvedAt)),
      this.db.$count(alertEvents),
      this.db.$count(alertRules, eq(alertRules.enabled, true)),
    ]);
    return { openAlerts, totalEvents, activeRules };
  }
}
