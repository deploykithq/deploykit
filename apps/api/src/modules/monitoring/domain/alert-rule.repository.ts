import type { AlertRule, AlertRuleChanges } from "./alert-rule";

/** Port: where alert rules are kept. */
export interface AlertRuleRepository {
  /** Newest first. */
  list(filter: { serviceId?: string; serviceType?: string }): Promise<AlertRule[]>;
  add(rule: AlertRule): Promise<void>;
  /** Null if there is no such rule. */
  update(id: string, changes: AlertRuleChanges): Promise<AlertRule | null>;
  /** Also deletes the alerts it raised. */
  delete(id: string): Promise<void>;
}
