import { z } from "zod";

export const deleteBackupDto = z.object({ id: z.string().uuid(), backupId: z.string().uuid() });
export const restoreBackupDto = deleteBackupDto.extend({
  safetyBackup: z.boolean().default(true),
});
