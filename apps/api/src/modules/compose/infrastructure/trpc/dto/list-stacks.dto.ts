import { z } from "zod";

export const listStacksDto = z.object({ projectId: z.string().uuid().optional() });
