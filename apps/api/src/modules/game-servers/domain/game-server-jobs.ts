import type { GameBackup } from "./game-backup";

/**
 * Port: work too long for a request. Jobs run one at a time and in order, so
 * a backup queued before another job has ended when that one starts.
 */
export interface GameServerJobs {
  backup(backup: GameBackup): Promise<void>;
  /** These four take the safety backup made for them, and check that it worked. */
  restore(backup: GameBackup, safety?: GameBackup): Promise<void>;
  applyMods(serverId: string, safety?: GameBackup): Promise<void>;
  updateImage(serverId: string, safety?: GameBackup): Promise<void>;
  regenerateWorld(
    serverId: string,
    safety: GameBackup,
    values: Record<string, string>,
  ): Promise<void>;
  /** Ids of the servers whose restore or new world is still to be done. */
  serversReplacingWorld(): Promise<string[]>;
}
