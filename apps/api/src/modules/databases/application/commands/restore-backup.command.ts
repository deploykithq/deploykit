import type { Actor } from "../../../../shared/application/actor";

export class RestoreBackupCommand {
  constructor(
    public readonly actor: Actor,
    public readonly databaseId: string,
    public readonly filename: string,
  ) {}
}
