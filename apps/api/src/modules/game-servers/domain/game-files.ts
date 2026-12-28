import type { GameServer } from "./game-server.entity";

export interface FileEntry {
  name: string;
  type: "file" | "directory" | "symlink" | "other";
  size: number;
  modifiedAt: string;
}

/** Port: the files in a server's volumes. Never leaves the volume it is given. */
export interface GameFiles {
  list(
    server: GameServer,
    volume: string,
    path: string,
  ): Promise<{ entries: FileEntry[]; truncated: boolean }>;
  /** Text files only. */
  read(
    server: GameServer,
    volume: string,
    path: string,
  ): Promise<{ content: string; size: number }>;
  write(
    server: GameServer,
    volume: string,
    path: string,
    content: string,
  ): Promise<{ size: number }>;
  /** Returns the path of the new directory. */
  makeDirectory(server: GameServer, volume: string, path: string, name: string): Promise<string>;
  delete(server: GameServer, volume: string, path: string): Promise<void>;
  rename(server: GameServer, volume: string, from: string, to: string): Promise<void>;
}
