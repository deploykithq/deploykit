import type { Actor } from "../../../../shared/application/actor";

export class GetWorldQuery {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
  ) {}
}
