import { z } from "zod";

export const rollbackApplicationDto = z.object({
  applicationId: z.string().uuid(),
  deploymentId: z.string().uuid(),
});
