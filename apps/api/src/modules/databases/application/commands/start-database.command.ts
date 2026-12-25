import type { Actor } from "../../../../shared/application/actor";

export class StartDatabaseCommand {
  constructor(
    public readonly actor: Actor,
    public readonly databaseId: string,
  ) {}
}
