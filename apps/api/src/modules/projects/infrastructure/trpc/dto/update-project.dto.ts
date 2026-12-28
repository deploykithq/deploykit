import { z } from "zod";

import { byIdDto } from "./project-id.dto";

export const updateProjectDto = byIdDto.extend({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional(),
});
