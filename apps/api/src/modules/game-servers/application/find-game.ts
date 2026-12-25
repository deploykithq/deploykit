import { DomainError } from "../../../shared/domain/errors";

import type { Game } from "../domain/game";
import type { GameCatalog } from "../domain/game-catalog";

export const findGame = async <TGame extends Game>(
  catalog: GameCatalog<unknown, TGame>,
  gameId: string,
): Promise<TGame> => {
  const game = await catalog.find(gameId);
  if (!game) throw new DomainError("NOT_FOUND", "Game not found");
  return game;
};
