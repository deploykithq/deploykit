import { z } from "zod";

import { byIdDto } from "./application-id.dto";

export const applicationLogsDto = byIdDto.extend({
  tail: z.number().int().min(1).max(5000).default(100),
});
