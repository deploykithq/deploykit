import type { Actor } from "@/shared/application/actor";
import type { GameValue } from "@/modules/game-servers/domain/game";
import type { ModSource } from "@/modules/game-servers/domain/mod";

export interface CreateGameServerInput {
  projectId: string;
  name: string;
  gameId: string;
  values: Record<string, GameValue>;
  /** By name. The others get the game's own. */
  ports?: Record<string, number>;
  memoryMb: number;
  cpuMillicores?: number;
  serverId?: string | null;
  modpack?: { source: ModSource; ref: string; versionId?: string };
  start: boolean;
}

export class CreateGameServerCommand {
  constructor(
    public readonly actor: Actor,
    public readonly input: CreateGameServerInput,
  ) {}
}
