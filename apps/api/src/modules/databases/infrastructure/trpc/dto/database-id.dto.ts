import { z } from "zod";

export const byIdDto = z.object({ id: z.string().uuid() });
