import type { Game } from "./game";

/** Port: the games that can be installed, from the public registry. */
export interface GameCatalog<TList = unknown, TGame extends Game = Game> {
  list(): Promise<TList>;
  find(gameId: string): Promise<TGame | null>;
  /** Forgets what it has cached. */
  refresh(): Promise<{ cleared: number }>;
}
