import { DomainError } from "@/shared/domain/errors";

import type { Game } from "@/modules/game-servers/domain/game";
import type { GameCatalog } from "@/modules/game-servers/domain/game-catalog";

export const findGame = async <TGame extends Game>(
  catalog: GameCatalog<unknown, TGame>,
  gameId: string,
): Promise<TGame> => {
  const game = await catalog.find(gameId);
  if (!game) throw new DomainError("NOT_FOUND", "Game not found");
  return game;
};
