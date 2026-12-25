import type { Actor } from "../../../../shared/application/actor";

export class CheckModUpdatesQuery {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
  ) {}
}
