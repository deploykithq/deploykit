import { MANIFEST_MAX_LENGTH, SECRETS_MAX_LENGTH } from "@deploykit/shared";
import { z } from "zod";

export const exportInstanceDto = z.object({ includeSecrets: z.boolean().default(false) });

export const exportProjectDto = exportInstanceDto.extend({ projectId: z.string().uuid() });

export const importDto = z.object({
  manifest: z.string().min(1).max(MANIFEST_MAX_LENGTH),
  secrets: z.string().max(SECRETS_MAX_LENGTH).optional(),
  dryRun: z.boolean().default(true),
  // Not "local": moving a service to another machine is not for a file to decide.
  onMissingServer: z.enum(["fail", "local"]).default("fail"),
});
