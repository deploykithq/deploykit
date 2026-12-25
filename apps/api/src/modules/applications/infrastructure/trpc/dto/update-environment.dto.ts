import { z } from "zod";

import { byIdDto } from "./application-id.dto";

export const updateEnvironmentDto = byIdDto.extend({
  envVars: z.record(z.string(), z.string()),
});
