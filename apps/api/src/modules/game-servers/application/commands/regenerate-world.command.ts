import type { Actor } from "@/shared/application/actor";
import type { GameValue } from "@/modules/game-servers/domain/game";

export class RegenerateWorldCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly values: Record<string, GameValue>,
  ) {}
}
