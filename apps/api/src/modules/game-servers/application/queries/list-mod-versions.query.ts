import type { Actor } from "@/shared/application/actor";
import type { ModKind, ModSource } from "@/modules/game-servers/domain/mod";

export interface ListModVersionsInput {
  /** Versions that fit this server… */
  serverId?: string;
  /** …or, before there is one, every version. */
  gameId?: string;
  source: ModSource;
  projectId: string;
  kind: ModKind;
}

export class ListModVersionsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly input: ListModVersionsInput,
  ) {}
}
