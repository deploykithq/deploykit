import { z } from "zod";

export const connectExistingDto = z.object({
  appId: z.number().int().positive(),
  privateKey: z.string().min(100).max(10_000),
  webhookSecret: z.string().min(1).max(255),
  clientId: z.string().max(100).optional(),
  clientSecret: z.string().max(255).optional(),
  apiBaseUrl: z.string().url().max(255).optional(),
  webBaseUrl: z.string().url().max(255).optional(),
});
