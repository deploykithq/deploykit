import type { Actor } from "../../../../shared/application/actor";

export class DeleteServerCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
  ) {}
}
