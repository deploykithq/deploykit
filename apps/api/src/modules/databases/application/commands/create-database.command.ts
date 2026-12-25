import type { Actor } from "../../../../shared/application/actor";
import type { NewDatabase } from "../../domain/database.entity";

export class CreateDatabaseCommand {
  constructor(
    public readonly actor: Actor,
    public readonly input: NewDatabase,
  ) {}
}
