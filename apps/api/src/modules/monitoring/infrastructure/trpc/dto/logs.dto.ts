import { z } from "zod";

export const searchLogsDto = z.object({
  serviceId: z.string().uuid(),
  query: z.string().max(200).optional(),
  level: z.enum(["error", "warn", "info", "debug", "fatal"]).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page: z.number().int().min(1).default(1),
});
