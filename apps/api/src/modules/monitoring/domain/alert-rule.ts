import type { Usage } from "./metrics";

/** Says when to raise an alert about a service, and where to send it. */
export interface AlertRule {
  id: string;
  serviceType: string;
  serviceId: string;
  serviceName: string | null;
  metric: string;
  operator: string;
  threshold: number;
  channel: string;
  channelConfig: Record<string, string> | null;
  /** How long it keeps quiet after an alert. */
  cooldownMinutes: number;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type NewAlertRule = Omit<
  AlertRule,
  "id" | "serviceName" | "channelConfig" | "enabled" | "createdAt" | "updatedAt"
> & { serviceName?: string; channelConfig?: Record<string, string> };

export type AlertRuleChanges = Partial<
  Pick<
    AlertRule,
    | "metric"
    | "operator"
    | "threshold"
    | "channel"
    | "channelConfig"
    | "cooldownMinutes"
    | "enabled"
  >
>;

export const createAlertRule = (input: NewAlertRule): AlertRule => {
  const now = new Date();
  return {
    ...input,
    id: crypto.randomUUID(),
    serviceName: input.serviceName ?? null,
    channelConfig: input.channelConfig ?? null,
    enabled: true,
    createdAt: now,
    updatedAt: now,
  };
};

/** Zero for a metric that is not measured here. */
export const valueFor = ({ metric }: AlertRule, usage: Usage): number => {
  switch (metric) {
    case "cpu":
      return usage.cpu;
    case "memory":
      return usage.memPercent;
    case "net_rx":
      return usage.netRx;
    case "net_tx":
      return usage.netTx;
    default:
      return 0;
  }
};

export const isBreached = ({ operator, threshold }: AlertRule, value: number): boolean =>
  operator === "gt" ? value > threshold : value < threshold;
