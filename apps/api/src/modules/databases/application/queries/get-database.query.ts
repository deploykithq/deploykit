import type { Actor } from "../../../../shared/application/actor";

export class GetDatabaseQuery {
  constructor(
    public readonly actor: Actor,
    public readonly databaseId: string,
  ) {}
}
