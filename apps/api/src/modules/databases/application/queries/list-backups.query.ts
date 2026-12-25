import type { Actor } from "../../../../shared/application/actor";

export class ListBackupsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly databaseId: string,
  ) {}
}
