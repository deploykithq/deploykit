import { z } from "zod";

import { byIdDto } from "./application-id.dto";

export const setMaintenanceDto = byIdDto.extend({
  enabled: z.boolean(),
  message: z.string().trim().max(500).optional(),
});
