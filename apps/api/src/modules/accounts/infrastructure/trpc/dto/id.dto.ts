import { z } from "zod";

/** Of a user or of an API token. */
export const byIdDto = z.object({ id: z.string().uuid() });
