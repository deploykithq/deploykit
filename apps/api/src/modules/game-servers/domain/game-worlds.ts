import type { GameServer } from "./game-server.entity";
import type { GameValue } from "./game";

/** Port: what of a server's volumes is its world. */
export interface GameWorlds<TInfo = unknown> {
  describe(server: GameServer): Promise<TInfo>;
  /**
   * The values a new world is created with. Refuses with BAD_REQUEST, also if
   * the game does not say where its world lives.
   */
  settingsFor(
    server: GameServer,
    input: Record<string, GameValue>,
  ): Promise<Record<string, string>>;
}
