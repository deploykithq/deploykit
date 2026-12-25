import type { Actor } from "../../../../shared/application/actor";

export class UpdateImageCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly safetyBackup: boolean,
  ) {}
}
