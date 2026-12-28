import { z } from "zod";

import { byIdDto } from "./project-id.dto";

export const updateStatusPageDto = byIdDto.extend({
  enabled: z.boolean(),
  slug: z
    .string()
    .regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers and hyphens only")
    .min(1)
    .max(80)
    .optional(),
  title: z.string().max(255).optional(),
});
