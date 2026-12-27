import { z } from "zod";

export const startManifestDto = z.object({
  organization: z.string().max(100).optional(),
  name: z.string().max(100).optional(),
});

export const completeManifestDto = z.object({
  code: z.string().min(1).max(255),
  state: z.string(),
});
