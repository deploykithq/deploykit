import { z } from "zod";

import { byIdDto } from "./id.dto";

export const updateServerDto = byIdDto.extend({
  name: z.string().min(1).max(100).optional(),
  host: z.string().min(1).max(255).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  username: z.string().max(100).optional(),
  sshKeyId: z.string().uuid().optional(),
});
