import { z } from "zod";

export const previewCronDto = z.object({
  cron: z.string().min(1).max(100),
  timezone: z.string().min(1).max(64),
});
