import type { Game } from "./game";
import type { GameServer } from "./game-server.entity";
import type { ModFilter, ModKind, Modpack, ModProject, ModSource, ModVersion } from "./mod";

export interface ModSearch {
  source: ModSource;
  query: string;
  offset: number;
}

export interface ModSearchResult {
  hits: ModProject[];
  total: number;
  offset: number;
  limit: number;
}

export interface ModSourceStatus {
  id: ModSource;
  search: boolean;
  install: boolean;
  /** Why it cannot do either. */
  reason?: string;
  modpacks: boolean;
}

export interface RequiredMods {
  /** False if the catalogue could not say; `reason` tells why. */
  checked: boolean;
  reason?: string;
  items: { project: ModProject; version: ModVersion }[];
  /** Required, but cannot be added. */
  skipped: { projectId: string; reason: string }[];
}

/**
 * Port: the sites mods come from. It refuses a source the game does not
 * declare, and with SERVICE_UNAVAILABLE when a site is down.
 */
export interface ModCatalog {
  sourcesOf(game: Game): Promise<ModSourceStatus[]>;
  /** Refuses with PRECONDITION_FAILED settings that take no mods. */
  filterFor(server: GameServer, kind?: ModKind): Promise<ModFilter>;
  /** Whether each start may bring a new version of the game, unlike the mods'. */
  followsLatest(server: GameServer): boolean;
  search(server: GameServer, search: ModSearch & { kind?: ModKind }): Promise<ModSearchResult>;
  searchModpacks(game: Game, search: ModSearch): Promise<ModSearchResult>;
  /** Newest first; all of them without a filter. */
  versionsOf(
    game: Game,
    source: ModSource,
    projectId: string,
    filter: ModFilter | null,
  ): Promise<ModVersion[]>;
  /** Refuses what is not there or cannot be installed. */
  findProject(game: Game, source: ModSource, ref: string): Promise<ModProject>;
  requiredBy(
    game: Game,
    source: ModSource,
    projectId: string,
    filter: ModFilter,
  ): Promise<RequiredMods>;
  findModpack(
    game: Game,
    ref: { source: ModSource; ref: string; versionId?: string },
  ): Promise<Modpack>;
  /** `destructive` if applying the changes takes mods away, or swaps the modpack. */
  pendingChanges(server: GameServer): Promise<{ pending: boolean; destructive: boolean }>;
}
