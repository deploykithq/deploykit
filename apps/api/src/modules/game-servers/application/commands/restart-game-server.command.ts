import type { Actor } from "../../../../shared/application/actor";

export class RestartGameServerCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
  ) {}
}
