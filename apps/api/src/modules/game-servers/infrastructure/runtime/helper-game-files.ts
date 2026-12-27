import { posix } from "path";

import {
  deletePath,
  listFiles,
  makeDirectory,
  readFile,
  renamePath,
  writeFile,
} from "@/modules/game-servers/infrastructure/containers/game-files";
import { toRow } from "@/modules/game-servers/infrastructure/persistence/game-server.mapper";

import type { GameFiles } from "@/modules/game-servers/domain/game-files";

/** Works in a throwaway container that mounts the volumes, never in the API's. */
export const helperGameFiles: GameFiles = {
  list: (server, volume, path) => listFiles(toRow(server), volume, path),
  read: (server, volume, path) => readFile(toRow(server), volume, path),
  write: (server, volume, path, content) => writeFile(toRow(server), volume, path, content),
  async makeDirectory(server, volume, path, name) {
    await makeDirectory(toRow(server), volume, path, name);
    return posix.join(path, name);
  },
  delete: (server, volume, path) => deletePath(toRow(server), volume, path),
  rename: (server, volume, from, to) => renamePath(toRow(server), volume, from, to),
};
