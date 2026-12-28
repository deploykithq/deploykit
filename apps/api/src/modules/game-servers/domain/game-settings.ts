import type { GameServer } from "./game-server.entity";
import type { Game, GameValue } from "./game";

/** Port: the rules for a game's variables, which the form shares. */
export interface GameSettings {
  /** Refuses with BAD_REQUEST. `generated` holds the blanks it filled in. */
  forNew(
    game: Game,
    input: Record<string, GameValue>,
  ): { values: Record<string, string>; generated: Record<string, string> };
  /** Only what was sent. Refuses with BAD_REQUEST. */
  forChange(
    game: Game,
    input: Record<string, GameValue>,
    current: Record<string, string>,
  ): Record<string, string>;
  /** Refuses with BAD_REQUEST if the values lead to no valid image. */
  imageOf(server: GameServer): string;
}
