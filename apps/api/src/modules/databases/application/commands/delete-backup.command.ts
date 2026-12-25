import type { Actor } from "../../../../shared/application/actor";

export class DeleteBackupCommand {
  constructor(
    public readonly actor: Actor,
    public readonly databaseId: string,
    public readonly filename: string,
  ) {}
}
