import type { Actor } from "../../../../shared/application/actor";

export class RemoveModCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly modId: string,
  ) {}
}
