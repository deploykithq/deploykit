import type { Actor } from "@/shared/application/actor";
import type { ModKind } from "@/modules/game-servers/domain/mod";
import type { ModSearch } from "@/modules/game-servers/domain/mod-catalog";

export class SearchModsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly search: ModSearch & { kind?: ModKind },
  ) {}
}
