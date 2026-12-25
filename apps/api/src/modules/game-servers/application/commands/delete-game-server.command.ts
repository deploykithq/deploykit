import type { Actor } from "../../../../shared/application/actor";

export class DeleteGameServerCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly deleteData: boolean,
  ) {}
}
