import type { Actor } from "../../../../shared/application/actor";

export class UpdateModCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly modId: string,
    public readonly changes: { enabled?: boolean; versionId?: string },
  ) {}
}
