import type { Actor } from "../../../../shared/application/actor";
import type { ModKind } from "../../domain/mod";
import type { ModSearch } from "../../domain/mod-catalog";

export class SearchModsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly search: ModSearch & { kind?: ModKind },
  ) {}
}
