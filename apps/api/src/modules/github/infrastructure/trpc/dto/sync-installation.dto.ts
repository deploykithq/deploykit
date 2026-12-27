import { z } from "zod";

/** GitHub's number, as it sent the browser back with it. */
export const syncInstallationDto = z.object({ installationId: z.number().int().positive() });
