import type { Actor } from "@/shared/application/actor";
import type { GameValue } from "@/modules/game-servers/domain/game";

export interface GameServerChanges {
  values?: Record<string, GameValue>;
  ports?: Record<string, number>;
  memoryMb?: number;
  /** Null lifts the limit. */
  cpuMillicores?: number | null;
}

export class UpdateGameServerCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly changes: GameServerChanges,
  ) {}
}
