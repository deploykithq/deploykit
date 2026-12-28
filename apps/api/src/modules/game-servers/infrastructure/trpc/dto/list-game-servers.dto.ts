import { z } from "zod";

export const listGameServersDto = z.object({ projectId: z.string().uuid() });
