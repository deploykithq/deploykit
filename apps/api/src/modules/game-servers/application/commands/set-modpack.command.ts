import type { Actor } from "../../../../shared/application/actor";
import type { ModSource } from "../../domain/mod";

export class SetModpackCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly modpack: { source: ModSource; ref: string; versionId?: string } | null,
  ) {}
}
