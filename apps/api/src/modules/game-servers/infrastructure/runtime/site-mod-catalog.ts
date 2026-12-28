import {
  listVersions,
  loadModEnv,
  lookupProject,
  resolveFilter,
  resolveModpack,
  resolveRequired,
  searchModpacks,
  searchMods,
  sourcesFor,
} from "@/modules/game-servers/infrastructure/catalogues/game-mods";
import {
  compatFilter,
  isDestructiveChange,
  modEnvPending,
  snapshotModEnv,
} from "@/modules/game-servers/infrastructure/catalogues/game-mods-env";
import { allValues } from "@/modules/game-servers/infrastructure/containers/game-server";
import { toRow } from "@/modules/game-servers/infrastructure/persistence/game-server.mapper";

import type { GameSpecT } from "@deploykit/shared";
import type { Game } from "@/modules/game-servers/domain/game";
import type { ModCatalog } from "@/modules/game-servers/domain/mod-catalog";

const specOf = (game: Game) => game as GameSpecT;

/** Modrinth, CurseForge and the Steam Workshop. */
export const siteModCatalog: ModCatalog = {
  sourcesOf: (game) => sourcesFor(specOf(game)),
  filterFor(server, kind) {
    const row = toRow(server);
    return resolveFilter(row, allValues(row), kind);
  },
  followsLatest(server) {
    const row = toRow(server);
    return compatFilter(row.spec, allValues(row), row.modpack).versionAlias !== null;
  },
  search(server, search) {
    const row = toRow(server);
    return searchMods(row, allValues(row), search);
  },
  searchModpacks: (game, search) => searchModpacks(specOf(game), search),
  versionsOf: (game, source, projectId, filter) =>
    listVersions(specOf(game), source, projectId, filter),
  findProject: (game, source, ref) => lookupProject(specOf(game), source, ref),
  requiredBy: (game, source, projectId, filter) =>
    resolveRequired(specOf(game), source, projectId, filter),
  findModpack: (game, ref) => resolveModpack(specOf(game), ref),
  async pendingChanges(server) {
    const row = toRow(server);
    const next = await loadModEnv(row);
    return {
      pending: modEnvPending(next, row.appliedModEnv),
      destructive: isDestructiveChange(row.appliedModEnv, snapshotModEnv(next), row.spec.mods),
    };
  },
};
