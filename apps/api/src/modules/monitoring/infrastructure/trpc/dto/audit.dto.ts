import { z } from "zod";

export const listAuditDto = z.object({
  page: z.number().int().min(1).default(1),
  userId: z.string().uuid().optional(),
  resourceType: z.string().optional(),
  action: z.string().optional(),
  search: z.string().max(100).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});
