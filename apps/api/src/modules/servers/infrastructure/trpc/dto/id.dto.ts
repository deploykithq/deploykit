import { z } from "zod";

/** Of a server or of an SSH key. */
export const byIdDto = z.object({ id: z.string().uuid() });
