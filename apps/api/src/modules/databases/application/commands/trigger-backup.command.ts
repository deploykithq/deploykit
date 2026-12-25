import type { Actor } from "../../../../shared/application/actor";

export class TriggerBackupCommand {
  constructor(
    public readonly actor: Actor,
    public readonly databaseId: string,
  ) {}
}
