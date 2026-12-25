import type { Actor } from "../../../../shared/application/actor";

export class RenamePathCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly volume: string,
    public readonly path: string,
    public readonly to: string,
  ) {}
}
