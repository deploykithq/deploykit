import type { Actor } from "../../../../shared/application/actor";
import type { ServerChanges } from "../../domain/server.entity";

export class UpdateServerCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly changes: ServerChanges,
  ) {}
}
