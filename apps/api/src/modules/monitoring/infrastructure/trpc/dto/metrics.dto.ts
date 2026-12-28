import { z } from "zod";

const serviceId = z.string().uuid();
const serviceType = z.enum(["application", "database", "compose", "game_server"]);
const metric = z.enum(["cpu", "memory", "net_rx", "net_tx"]);
const operator = z.enum(["gt", "lt"]);
const channel = z.enum(["ui", "slack", "webhook"]);
const threshold = z.number().int().min(0).max(100);
const channelConfig = z.record(z.string());
const cooldownMinutes = z.number().int().min(1).max(1440);

export const historyDto = z.object({ serviceId });

export const timeseriesDto = z.object({
  serviceId,
  range: z.enum(["1h", "6h", "24h", "7d", "30d"]).default("24h"),
});

export const listRulesDto = z
  .object({ serviceId: serviceId.optional(), serviceType: serviceType.optional() })
  .optional();

export const createRuleDto = z.object({
  serviceType,
  serviceId,
  serviceName: z.string().max(255).optional(),
  metric,
  operator,
  threshold,
  channel,
  channelConfig: channelConfig.optional(),
  cooldownMinutes: cooldownMinutes.default(15),
});

export const updateRuleDto = z.object({
  id: z.string().uuid(),
  metric: metric.optional(),
  operator: operator.optional(),
  threshold: threshold.optional(),
  channel: channel.optional(),
  channelConfig: channelConfig.optional(),
  cooldownMinutes: cooldownMinutes.optional(),
  enabled: z.boolean().optional(),
});

export const deleteRuleDto = z.object({ id: z.string().uuid() });

export const recentEventsDto = z
  .object({
    serviceId: serviceId.optional(),
    limit: z.number().int().min(1).max(200).default(50),
    onlyOpen: z.boolean().default(false),
  })
  .optional();
