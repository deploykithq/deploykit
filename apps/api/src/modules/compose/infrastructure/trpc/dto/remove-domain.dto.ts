import { z } from "zod";

export const removeDomainDto = z.object({ domainId: z.string().uuid() });
