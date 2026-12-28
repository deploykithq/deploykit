import type { GameServer } from "./game-server.entity";

/** Port: tells the project's channels how a backup went. It never fails, nor is waited for. */
export interface BackupNews {
  completed(server: GameServer, sizeBytes: number): void;
  failed(server: GameServer, error: string): void;
}
