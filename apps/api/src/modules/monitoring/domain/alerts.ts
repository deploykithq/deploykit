import type { AlertRule } from "./alert-rule";
import type { RunningService } from "./running-service";

export interface Alert {
  id: string;
  ruleId: string;
  serviceId: string;
  serviceType: string;
  serviceName: string;
  metric: string;
  value: number;
  message: string;
}

export const alertOf = (rule: AlertRule, service: RunningService, value: number): Alert => {
  const label = LABELS[rule.metric] ?? rule.metric;
  const limit = `${rule.operator === "gt" ? ">" : "<"} ${rule.threshold}`;
  return {
    id: crypto.randomUUID(),
    ruleId: rule.id,
    serviceId: service.id,
    serviceType: service.type,
    serviceName: service.name,
    metric: rule.metric,
    value,
    message: `${label} on "${service.name}" is ${value.toFixed(1)} (threshold ${limit})`,
  };
};

const LABELS: Record<string, string> = {
  cpu: "CPU",
  memory: "Memory",
  net_rx: "Network RX",
  net_tx: "Network TX",
};

/** Port: the alerts that were raised. */
export interface AlertRepository {
  add(alert: Alert): Promise<void>;
  /** The id of one the rule raised that is not over yet. */
  findOpen(ruleId: string): Promise<string | null>;
  resolve(id: string): Promise<void>;
}

/** Port: tells whoever may see the service. */
export interface AlertNews {
  raised(rule: AlertRule, alert: Alert): Promise<void>;
  resolved(rule: AlertRule, alertId: string): Promise<void>;
}
