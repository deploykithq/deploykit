import type { GameServer } from "./game-server.entity";

export interface GameConsole {
  /**
   * The reply, or null if it can only be seen in the logs. Refuses with
   * BAD_REQUEST if the server cannot take commands now.
   */
  send(server: GameServer, command: string): Promise<string | null>;
}
