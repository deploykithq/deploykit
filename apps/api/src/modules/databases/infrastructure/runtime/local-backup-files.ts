import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, unlinkSync } from "fs";
import { posix } from "path";

import { getDockerForServer } from "@/shared/infrastructure/docker/docker-for-server";
import {
  DUMP_EXTENSION,
  dumpCommand,
  REDIS_LOAD,
  REDIS_READY,
  restoreCommand,
} from "./engine-commands";

import type { ContainerHost } from "@/shared/infrastructure/docker/docker-host";
import type { BackupFile, BackupFiles } from "@/modules/databases/domain/backups";
import type { Database } from "@/modules/databases/domain/database.entity";

/** On the server DeployKit runs on, wherever the database is. */
const ROOT = "/var/backups/deploykit";
/** Of a backup still being made, or cut short. */
const PARTIAL = ".partial";

const TIMEOUT_MS = 300_000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Null for a name Docker would not accept. Such a database can exist as a row,
 * but it never had a container to back up, and its name could lead out of the
 * directory ("../..") or into the game servers' ("@games").
 */
const directoryOf = ({ name }: Database): string | null =>
  /^[a-zA-Z0-9_.-]+$/.test(name) && name !== "." && name !== ".." ? posix.join(ROOT, name) : null;

/** Null if there is no such file. */
const fileOf = (database: Database, filename: string): string | null => {
  const directory = directoryOf(database);
  const file = directory && posix.join(directory, posix.basename(filename));
  return file && existsSync(file) ? file : null;
};

const targetOf = (database: Database) => {
  const { type, name, dbUser, databaseName } = database.toState();
  return { type, user: dbUser || "admin", database: databaseName || name };
};

const containerOf = async (
  database: Database,
): Promise<{ docker: ContainerHost; containerId: string }> => {
  if (!database.containerId) throw new Error("Database has no running container");
  const { docker } = await getDockerForServer(database.serverId);
  return { docker, containerId: database.containerId };
};

export class LocalBackupFiles implements BackupFiles {
  async create(database: Database): Promise<string> {
    const directory = directoryOf(database);
    if (!directory) throw new Error(`"${database.name}" cannot name a backup directory`);
    const { docker, containerId } = await containerOf(database);
    mkdirSync(directory, { recursive: true });

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `${database.name}_${timestamp}.${DUMP_EXTENSION[database.type]}`;
    const partial = posix.join(directory, filename + PARTIAL);
    try {
      await docker.execInContainer(containerId, dumpCommand(targetOf(database)), {
        outputFile: partial,
        timeoutMs: TIMEOUT_MS,
      });
      renameSync(partial, posix.join(directory, filename));
    } catch (err) {
      rmSync(partial, { force: true });
      throw err;
    }
    return filename;
  }

  async prune(database: Database): Promise<void> {
    const directory = directoryOf(database);
    if (!directory || !existsSync(directory)) return;
    const oldest = Date.now() - database.toState().backupRetention * DAY_MS;
    for (const filename of readdirSync(directory)) {
      const file = posix.join(directory, filename);
      if (statSync(file).mtimeMs < oldest) unlinkSync(file);
    }
  }

  async list(database: Database): Promise<BackupFile[]> {
    const directory = directoryOf(database);
    if (!directory || !existsSync(directory)) return [];
    return readdirSync(directory)
      .filter((filename) => !filename.endsWith(PARTIAL))
      .map((filename) => {
        const { size, mtime } = statSync(posix.join(directory, filename));
        return { filename, size, createdAt: mtime.toISOString() };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async has(database: Database, filename: string): Promise<boolean> {
    return fileOf(database, filename) !== null;
  }

  async delete(database: Database, filename: string): Promise<void> {
    const file = fileOf(database, filename);
    if (file) unlinkSync(file);
  }

  async restore(database: Database, filename: string): Promise<void> {
    const file = fileOf(database, filename);
    if (!file) throw new Error(`Backup ${filename} does not exist`);
    const { docker, containerId } = await containerOf(database);
    const run = (argv: string[], inputFile?: string) =>
      docker.execInContainer(containerId, argv, { inputFile, timeoutMs: TIMEOUT_MS });

    await run(restoreCommand(targetOf(database), statSync(file).size), file);
    if (database.type !== "redis") return;

    const startedAt = await docker.getStartedAt(containerId);
    await run(REDIS_LOAD).catch(() => {});
    await this.untilRestarted(docker, containerId, startedAt);
    await run(REDIS_READY);
  }

  /** Docker does it on its own, unless the container was told not to. */
  private async untilRestarted(
    docker: ContainerHost,
    containerId: string,
    startedAt: string | null,
  ): Promise<void> {
    for (let attempt = 0; attempt < 30; attempt++) {
      if ((await docker.getStartedAt(containerId)) !== startedAt) return;
      await new Promise((resolve) => setTimeout(resolve, 500));
      // Rejects if it is running already, which is what we want of it.
      await docker.start(containerId).catch(() => {});
    }
    throw new Error("Redis did not restart, so nothing was restored");
  }
}
