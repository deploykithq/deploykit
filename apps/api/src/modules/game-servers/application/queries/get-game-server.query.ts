import type { Actor } from "../../../../shared/application/actor";

export class GetGameServerQuery {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
  ) {}
}
