import { taskTargetSchema } from "@deploykit/shared";
import { z } from "zod";

export const listRunsDto = z.object({
  target: taskTargetSchema,
  taskId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(100).default(25),
});
