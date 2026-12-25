import { z } from "zod";

import { byIdDto } from "./stack-id.dto";

export const listDeploymentsDto = byIdDto.extend({
  limit: z.number().int().min(1).max(50).default(20),
});
