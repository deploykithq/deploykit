import { z } from "zod";

/** The project itself, or a membership. */
export const byIdDto = z.object({ id: z.string().uuid() });

export const byProjectIdDto = z.object({ projectId: z.string().uuid() });
