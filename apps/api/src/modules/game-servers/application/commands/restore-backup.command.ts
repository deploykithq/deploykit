import type { Actor } from "../../../../shared/application/actor";

export class RestoreBackupCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly backupId: string,
    public readonly safetyBackup: boolean,
  ) {}
}
