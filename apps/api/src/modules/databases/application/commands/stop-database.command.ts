import type { Actor } from "../../../../shared/application/actor";

export class StopDatabaseCommand {
  constructor(
    public readonly actor: Actor,
    public readonly databaseId: string,
  ) {}
}
