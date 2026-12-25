import { getGame, listGames, refreshGameCatalog } from "../../../../services/game-catalog";

import type { GameSpecT } from "@deploykit/shared";
import type { GameCatalogListI } from "../../../../services/game-catalog";
import type { GameCatalog } from "../../domain/game-catalog";

export const registryGameCatalog: GameCatalog<GameCatalogListI, GameSpecT> = {
  list: () => listGames(),
  find: (gameId) => getGame(gameId),
  refresh: () => refreshGameCatalog(),
};
