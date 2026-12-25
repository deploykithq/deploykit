import type { Actor } from "../../../../shared/application/actor";
import type { ModSource } from "../../domain/mod";

export class AddModCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly source: ModSource,
    public readonly ref: string,
    public readonly versionId?: string,
  ) {}
}
