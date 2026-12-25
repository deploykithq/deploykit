import { z } from "zod";

import { byIdDto } from "./stack-id.dto";

export const deployStackDto = byIdDto.extend({
  mode: z.enum(["up", "redeploy"]).default("up"),
});
