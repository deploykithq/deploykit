import type { Game } from "./game";
import type { GamePort } from "./game-server.entity";

/** Port: which of the host's ports each server gets. */
export interface HostPorts {
  /**
   * The chosen ports, or the game's own for those not chosen. Refuses with
   * CONFLICT, suggesting others, if any is in use other than by `serverId`.
   */
  allocate(game: Game, chosen: Record<string, number>, serverId?: string): Promise<GamePort[]>;
}
