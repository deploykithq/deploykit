import * as fs from "fs";
import * as path from "path";

import { downloadPath, uploadFile } from "../containers/game-files";
import { gameBackupDir } from "../containers/game-server";
import { toRow } from "../persistence/game-server.mapper";

import type { Readable } from "stream";
import type { FileTransfers } from "../../domain/file-transfers";

export const streamedFileTransfers: FileTransfers<Readable> = {
  upload: (server, { volume, directory, name, size }, content) =>
    uploadFile(toRow(server), volume, directory, name, size, content),

  download: (server, volume, target) => downloadPath(toRow(server), volume, target),

  async openBackup(server, { filename }) {
    const file = path.join(gameBackupDir(server.id), filename);
    const stat = await fs.promises.stat(file).catch(() => null);
    return (
      stat && {
        stream: fs.createReadStream(file),
        fileName: `${server.name}-${filename}`,
        size: stat.size,
      }
    );
  },
};
