import { z } from "zod";

export const templateIdDto = z.object({ id: z.string().min(1).max(64) });

export const importTemplateDto = z.union([
  z.object({
    source: z.literal("inline"),
    spec: z.string().min(1).max(200_000),
    compose: z.string().min(1).max(500_000),
  }),
  z.object({ source: z.literal("url"), url: z.string().url().max(500) }),
]);
