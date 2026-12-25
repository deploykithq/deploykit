import * as fs from "fs";
import * as path from "path";

import { assertValidCron } from "../../../../lib/cron";
import { isRateLimited } from "../../../../lib/redis";
import { removeGameBackupSchedule, upsertGameBackupSchedule } from "../../../../lib/task-scheduler";
import { sendConsoleCommand } from "../../../../services/game-console";
import { checkImageUpdate } from "../../../../services/game-image";
import { allValues, gameBackupDir } from "../../../../services/game-server";
import { checkWorldValues, NO_WORLD, worldFor, worldInfo } from "../../../../services/game-world";
import { resolveHostAddress } from "../../../../services/stack-domain";
import { DomainError } from "../../../../shared/domain/errors";
import { toRow } from "../persistence/game-server.mapper";

import type { RateLimiter } from "../../application/rate-limiter";
import type { BackupArchives } from "../../domain/backup-archives";
import type { BackupSchedule } from "../../domain/backup-schedule";
import type { GameConsole } from "../../domain/game-console";
import type { GameImages } from "../../domain/game-images";
import type { GameWorlds } from "../../domain/game-worlds";
import type { HostAddress } from "../../domain/host-address";

/** Ports that one or two calls to `services/` or `lib/` are enough for. */

export const gameConsole: GameConsole = {
  send: (server, command) => sendConsoleCommand(toRow(server), command),
};

export const gameImages: GameImages = {
  check: (server) => checkImageUpdate(toRow(server)),
};

export const gameWorlds: GameWorlds<Awaited<ReturnType<typeof worldInfo>>> = {
  describe: (server) => worldInfo(toRow(server)),
  async settingsFor(server, input) {
    const row = toRow(server);
    const world = await worldFor(row);
    if (!world) throw new DomainError("BAD_REQUEST", NO_WORLD);
    return checkWorldValues(row.spec, world, input, allValues(row));
  },
};

export const hostAddress: HostAddress = {
  find: () => resolveHostAddress(null),
};

export const backupArchives: BackupArchives = {
  async delete({ gameServerId, filename }) {
    if (!filename) return;
    const file = path.join(gameBackupDir(gameServerId), filename);
    await fs.promises.rm(file, { force: true }).catch(() => {});
  },
};

export const backupSchedule: BackupSchedule = {
  assertValid(cron) {
    try {
      assertValidCron(cron, "UTC");
    } catch (err) {
      throw new DomainError("BAD_REQUEST", (err as Error).message);
    }
  },
  apply: (server) => upsertGameBackupSchedule(server.toState()),
  remove: (serverId) => removeGameBackupSchedule(serverId),
};

export const redisRateLimiter: RateLimiter = {
  isLimited: (key, max, windowMs) => isRateLimited(key, max, windowMs),
};
