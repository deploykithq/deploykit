import type { Actor } from "../../../../shared/application/actor";

export class StopGameServerCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
  ) {}
}
