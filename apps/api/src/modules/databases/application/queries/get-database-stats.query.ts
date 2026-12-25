import type { Actor } from "../../../../shared/application/actor";

export class GetDatabaseStatsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly databaseId: string,
  ) {}
}
