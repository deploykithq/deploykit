import type { GameBackup } from "./game-backup";
import type { GameServer } from "./game-server.entity";

/**
 * Port: archives of what a game says is worth keeping. It reaches the volumes
 * whether or not the server runs.
 */
export interface WorldArchives {
  /** Returns its size. Leaves no file behind if it fails. */
  create(server: GameServer, filename: string): Promise<number>;
  /** Rejects if the file is not there. */
  assertPresent(backup: GameBackup): Promise<void>;
  /** Puts an archive back in place of what there is now, all of it. */
  restore(server: GameServer, backup: GameBackup): Promise<void>;
}
