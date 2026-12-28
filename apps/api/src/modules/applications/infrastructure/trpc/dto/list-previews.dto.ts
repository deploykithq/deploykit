import { z } from "zod";

export const listPreviewsDto = z.object({ parentId: z.string().uuid() });
