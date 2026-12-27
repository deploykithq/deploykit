import { z } from "zod";

import { NOTIFICATION_EVENTS } from "../../../../../db/schema/index";
import { isLiterallyPublicUrl } from "../../../../../shared/infrastructure/security/ssrf";

const type = z.enum(["discord", "slack", "telegram", "email", "webhook"]);
const events = z.array(z.enum(NOTIFICATION_EVENTS as unknown as [string, ...string[]])).min(1);
const name = z.string().min(1).max(100);

const URL_KEYS = ["url", "webhookUrl"];

/**
 * DeployKit will send requests to these, so none may point inside its network.
 * What a name resolves to is checked again before each request.
 */
const config = z.record(z.string(), z.string()).superRefine((value, ctx) => {
  for (const key of URL_KEYS) {
    const url = value[key];
    if (url && !isLiterallyPublicUrl(url)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${key} must be a public http(s) URL`,
        path: [key],
      });
    }
  }
});

export const byIdDto = z.object({ id: z.string().uuid() });

export const listChannelsDto = z.object({ projectId: z.string().uuid().optional() });

export const createChannelDto = z.object({
  projectId: z.string().uuid().nullable().optional(),
  name,
  type,
  config,
  events,
  enabled: z.boolean().default(true),
});

export const updateChannelDto = byIdDto.extend({
  name: name.optional(),
  config: config.optional(),
  events: events.optional(),
  enabled: z.boolean().optional(),
});

export const testChannelDto = z.object({ type, config });

/** To choose from: "deploy.failed" is "Deploy → Failed". */
export const EVENT_OPTIONS = NOTIFICATION_EVENTS.map((value) => ({
  value,
  label: value.replace(/\./g, " → ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
}));
