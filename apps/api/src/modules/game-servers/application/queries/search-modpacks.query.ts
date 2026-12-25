import type { Actor } from "../../../../shared/application/actor";
import type { ModSearch } from "../../domain/mod-catalog";

export class SearchModpacksQuery {
  constructor(
    public readonly actor: Actor,
    public readonly gameId: string,
    public readonly search: ModSearch,
  ) {}
}
