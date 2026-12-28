import { z } from "zod";

import { byIdDto } from "./stack-id.dto";

export const containerLogsDto = byIdDto.extend({
  containerId: z.string().min(1).max(100),
  tail: z.number().int().min(1).max(5000).default(200),
});
