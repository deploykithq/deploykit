import { z } from "zod";

/** Of a task or of a run. */
export const byIdDto = z.object({ id: z.string().uuid() });
