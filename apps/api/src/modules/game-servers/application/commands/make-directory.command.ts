import type { Actor } from "../../../../shared/application/actor";

export class MakeDirectoryCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly volume: string,
    public readonly path: string,
    public readonly name: string,
  ) {}
}
