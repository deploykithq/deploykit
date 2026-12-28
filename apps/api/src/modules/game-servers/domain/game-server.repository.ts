import type { GameServer } from "./game-server.entity";

export interface GameServerRepository {
  /** With its ports. */
  findById(id: string): Promise<GameServer | null>;
  /** Those whose world a job is replacing, or was. */
  listReplacingWorld(): Promise<GameServer[]>;
  isNameTaken(name: string): Promise<boolean>;
  /**
   * Inserts a new server, or writes what changed since it was loaded, ports
   * included. Refuses with CONFLICT if its name or a port was just taken.
   */
  save(server: GameServer): Promise<void>;
  /** Its ports, mods and backup records go with it. */
  delete(id: string): Promise<void>;
}
