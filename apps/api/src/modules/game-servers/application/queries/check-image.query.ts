import type { Actor } from "../../../../shared/application/actor";

export class CheckImageQuery {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
  ) {}
}
