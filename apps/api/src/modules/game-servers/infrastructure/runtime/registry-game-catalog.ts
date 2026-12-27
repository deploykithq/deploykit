import {
  getGame,
  listGames,
  refreshGameCatalog,
} from "@/modules/game-servers/infrastructure/catalogues/game-catalog";

import type { GameSpecT } from "@deploykit/shared";
import type { GameCatalogListI } from "@/modules/game-servers/infrastructure/catalogues/game-catalog";
import type { GameCatalog } from "@/modules/game-servers/domain/game-catalog";

export const registryGameCatalog: GameCatalog<GameCatalogListI, GameSpecT> = {
  list: () => listGames(),
  find: (gameId) => getGame(gameId),
  refresh: () => refreshGameCatalog(),
};
