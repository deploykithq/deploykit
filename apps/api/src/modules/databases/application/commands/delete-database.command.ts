import type { Actor } from "../../../../shared/application/actor";

export class DeleteDatabaseCommand {
  constructor(
    public readonly actor: Actor,
    public readonly databaseId: string,
  ) {}
}
