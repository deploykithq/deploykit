import { z } from "zod";

import { byIdDto } from "./database-id.dto";

export const updateBackupConfigDto = byIdDto.extend({
  backupEnabled: z.boolean(),
  backupCron: z.string().max(100).optional(),
  backupRetention: z.number().int().min(1).max(365).optional(),
});
