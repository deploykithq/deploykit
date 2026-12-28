import type { AlertRule, AlertRuleChanges } from "./alert-rule";

/** Port: where alert rules are kept. */
export interface AlertRuleRepository {
  findById(id: string): Promise<AlertRule | null>;
  /** Newest first. Of the services of these projects, or of all if null. */
  list(
    filter: { serviceId?: string; serviceType?: string },
    projectIds: string[] | null,
  ): Promise<AlertRule[]>;
  /** Those to check of a service. */
  listEnabled(serviceId: string): Promise<AlertRule[]>;
  add(rule: AlertRule): Promise<void>;
  /** Null if there is no such rule. */
  update(id: string, changes: AlertRuleChanges): Promise<AlertRule | null>;
  /** Also deletes the alerts it raised. */
  delete(id: string): Promise<void>;
}
