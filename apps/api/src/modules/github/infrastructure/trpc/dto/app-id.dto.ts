import { z } from "zod";

/** Our id of the App, not GitHub's number. */
export const appIdDto = z.object({ appId: z.string().uuid() });

export const disconnectDto = appIdDto.extend({ confirm: z.boolean().default(false) });
