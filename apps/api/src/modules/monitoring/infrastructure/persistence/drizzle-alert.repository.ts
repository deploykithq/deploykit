import { and, eq, isNull } from "drizzle-orm";

import { alertEvents } from "../../../../db/schema/index";

import type { DB } from "../../../../db/index";
import type { Alert, AlertRepository } from "../../domain/alerts";

export class DrizzleAlertRepository implements AlertRepository {
  constructor(private readonly db: DB) {}

  async add(alert: Alert): Promise<void> {
    await this.db.insert(alertEvents).values(alert);
  }

  async findOpen(ruleId: string): Promise<string | null> {
    const open = await this.db.query.alertEvents.findFirst({
      where: and(eq(alertEvents.ruleId, ruleId), isNull(alertEvents.resolvedAt)),
      columns: { id: true },
    });
    return open?.id ?? null;
  }

  async resolve(id: string): Promise<void> {
    await this.db.update(alertEvents).set({ resolvedAt: new Date() }).where(eq(alertEvents.id, id));
  }
}
