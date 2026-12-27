import { z } from "zod";

export const pruneAllImagesDto = z.object({
  keep: z.number().int().min(1).max(20).default(3),
  dryRun: z.boolean().default(false),
});

/** Null is the local server. */
export const pruneImagesDto = pruneAllImagesDto.extend({ serverId: z.string().uuid().nullable() });
