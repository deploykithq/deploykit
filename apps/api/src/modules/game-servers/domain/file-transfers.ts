import type { GameBackup } from "./game-backup";
import type { GameServer } from "./game-server.entity";

export interface FileDownload<TStream> {
  stream: TStream;
  fileName: string;
  size?: number;
}

export interface FileUpload {
  volume: string;
  directory: string;
  name: string;
  size: number;
}

/** Port: files too big to hold in memory, in and out of a server's volumes. */
export interface FileTransfers<TStream> {
  upload(server: GameServer, file: FileUpload, content: TStream): Promise<void>;
  /** A directory comes as an archive. */
  download(server: GameServer, volume: string, path: string): Promise<FileDownload<TStream>>;
  /** Null if its file is not there. */
  openBackup(server: GameServer, backup: GameBackup): Promise<FileDownload<TStream> | null>;
}
