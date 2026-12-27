import { and, desc, eq } from "drizzle-orm";

import { alertRules } from "@/db/schema/index";
import { isServiceOf } from "./services-of";

import type { DB } from "@/db/index";
import type { AlertRule, AlertRuleChanges } from "@/modules/monitoring/domain/alert-rule";
import type { AlertRuleRepository } from "@/modules/monitoring/domain/alert-rule.repository";

export class DrizzleAlertRuleRepository implements AlertRuleRepository {
  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<AlertRule | null> {
    const rule = await this.db.query.alertRules.findFirst({ where: eq(alertRules.id, id) });
    return rule ?? null;
  }

  list(
    { serviceId, serviceType }: { serviceId?: string; serviceType?: string },
    projectIds: string[] | null,
  ): Promise<AlertRule[]> {
    return this.db.query.alertRules.findMany({
      where: and(
        serviceId ? eq(alertRules.serviceId, serviceId) : undefined,
        serviceType ? eq(alertRules.serviceType, serviceType) : undefined,
        isServiceOf(this.db, alertRules.serviceId, projectIds),
      ),
      orderBy: [desc(alertRules.createdAt)],
    });
  }

  listEnabled(serviceId: string): Promise<AlertRule[]> {
    return this.db.query.alertRules.findMany({
      where: and(eq(alertRules.serviceId, serviceId), eq(alertRules.enabled, true)),
    });
  }

  async add(rule: AlertRule): Promise<void> {
    await this.db.insert(alertRules).values(rule);
  }

  async update(id: string, changes: AlertRuleChanges): Promise<AlertRule | null> {
    const [rule] = await this.db
      .update(alertRules)
      .set({ ...changes, updatedAt: new Date() })
      .where(eq(alertRules.id, id))
      .returning();
    return rule ?? null;
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(alertRules).where(eq(alertRules.id, id));
  }
}
