import * as fs from "fs";
import * as path from "path";

import { assertValidCron } from "../../../../shared/infrastructure/queue/cron";
import { isRateLimited } from "../../../../shared/infrastructure/redis/redis";
import { sendConsoleCommand } from "../containers/game-console";
import { catalogueImage, checkImageUpdate, resolveFor } from "../containers/game-image";
import { ensureHelper, helperName } from "../containers/game-files";
import { allValues, gameBackupDir } from "../containers/game-server";
import {
  checkWorldValues,
  clearWorld,
  NO_WORLD,
  worldFor,
  worldInfo,
} from "../containers/game-world";
import { getDockerForServer } from "../../../../shared/infrastructure/docker/docker-for-server";
import { resolveHostAddress } from "../../../../shared/infrastructure/host-address";
import { DomainError } from "../../../../shared/domain/errors";
import { toRow } from "../persistence/game-server.mapper";
import { scheduleGameBackups, unscheduleGameBackups } from "./game-backup-queue";

import type { RateLimiter } from "../../application/rate-limiter";
import type { BackupArchives } from "../../domain/backup-archives";
import type { BackupSchedule } from "../../domain/backup-schedule";
import type { GameConsole } from "../../domain/game-console";
import type { GameImages } from "../../domain/game-images";
import type { GameWorlds } from "../../domain/game-worlds";
import type { HostAddress } from "../../domain/host-address";

/** Ports that take little more than a call. */

export const gameConsole: GameConsole = {
  send: (server, command) => sendConsoleCommand(toRow(server), command),
};

export const gameImages: GameImages = {
  check: (server) => checkImageUpdate(toRow(server)),
  latestOf: (server) => catalogueImage(toRow(server)),
  async pull(server) {
    const row = toRow(server);
    const { docker } = await getDockerForServer(null);
    await docker.pullImage(await resolveFor(row, row.spec));
  },
};

export const gameWorlds: GameWorlds<Awaited<ReturnType<typeof worldInfo>>> = {
  describe: (server) => worldInfo(toRow(server)),
  isDeclared: async (server) => (await worldFor(toRow(server))) !== null,
  async clear(server) {
    const row = toRow(server);
    const world = await worldFor(row);
    if (!world) throw new Error(NO_WORLD);
    const helper = await ensureHelper(row, {
      name: helperName(row, "world"),
      purpose: "backup",
      readOnly: false,
      volumes: [world.volume],
    });
    try {
      await clearWorld(helper, world);
    } finally {
      await helper.remove({ force: true }).catch(() => {});
    }
  },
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
  apply: (server) => scheduleGameBackups(server.toState()),
  remove: (serverId) => unscheduleGameBackups(serverId),
};

export const redisRateLimiter: RateLimiter = {
  isLimited: (key, max, windowMs) => isRateLimited(key, max, windowMs),
};
