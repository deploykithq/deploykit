import type { Actor } from "@/shared/application/actor";
import type { BackupConfig } from "@/modules/databases/domain/database.entity";

export class UpdateBackupConfigCommand {
  constructor(
    public readonly actor: Actor,
    public readonly databaseId: string,
    public readonly config: BackupConfig,
  ) {}
}
