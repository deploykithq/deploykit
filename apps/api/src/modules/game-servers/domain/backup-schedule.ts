import type { GameServer } from "./game-server.entity";

export interface BackupSchedule {
  /** Refuses with BAD_REQUEST what the scheduler would not run. */
  assertValid(cron: string): void;
  /** Schedules the server's backups as it says, or stops them. */
  apply(server: GameServer): Promise<void>;
  remove(serverId: string): Promise<void>;
}
