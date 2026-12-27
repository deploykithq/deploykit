import * as fs from "fs";
import * as path from "path";
import { PassThrough } from "stream";
import { pipeline } from "stream/promises";

import { docker } from "@/shared/infrastructure/docker/docker-daemon";
import {
  ensureHelper,
  execIn,
  helperName,
  MOUNT_ROOT,
} from "@/modules/game-servers/infrastructure/containers/game-files";
import { gameBackupDir } from "@/modules/game-servers/infrastructure/containers/game-server";
import { toRow } from "@/modules/game-servers/infrastructure/persistence/game-server.mapper";

import type Docker from "dockerode";
import type { GameServerT } from "@/db/schema/index";
import type { GameBackup } from "@/modules/game-servers/domain/game-backup";
import type { WorldArchives } from "@/modules/game-servers/domain/world-archives";

const volumesOf = (row: GameServerT) =>
  row.spec.volumes.flatMap(({ name, backup }) => (backup === false ? [] : [{ name, backup }]));

/** Relative to where the helper mounts the volumes: "data", "config/worlds". */
const includedIn = (row: GameServerT): string[] =>
  volumesOf(row).flatMap(({ name, backup }) =>
    backup.include.map((one) => (one === "." ? name : path.posix.join(name, one))),
  );

const fileOf = ({ gameServerId, filename }: Pick<GameBackup, "gameServerId" | "filename">) =>
  path.join(gameBackupDir(gameServerId), filename);

/** The volumes are only ever mounted in a container that is gone right after. */
const withHelper = async <T>(
  row: GameServerT,
  readOnly: boolean,
  use: (helper: Docker.Container) => Promise<T>,
): Promise<T> => {
  const helper = await ensureHelper(row, {
    name: helperName(row, readOnly ? "backup" : "restore"),
    purpose: "backup",
    readOnly,
    volumes: volumesOf(row).map((volume) => volume.name),
  });
  try {
    return await use(helper);
  } finally {
    await helper.remove({ force: true }).catch(() => {});
  }
};

/** Runs it in a container with its output going to a file. */
const execToFile = async (helper: Docker.Container, cmd: string[], file: string): Promise<void> => {
  const exec = await helper.exec({ Cmd: cmd, AttachStdout: true, AttachStderr: true });
  const stream = await exec.start({ hijack: true, stdin: false });
  const [stdout, stderr] = [new PassThrough(), new PassThrough()];
  const complaints: Buffer[] = [];
  stderr.on("data", (chunk: Buffer) => complaints.push(chunk));
  docker.modem.demuxStream(stream, stdout, stderr);
  stream.on("end", () => stdout.end());
  stream.on("close", () => stdout.end());
  stream.on("error", (err) => stdout.destroy(err));
  await pipeline(stdout, fs.createWriteStream(file, { mode: 0o600 }));

  const { ExitCode } = await exec.inspect();
  if (ExitCode !== 0) {
    const reason = Buffer.concat(complaints).toString("utf8").slice(0, 2000).trim();
    throw new Error(`tar failed (${ExitCode ?? -1}): ${reason}`);
  }
};

export const helperWorldArchives: WorldArchives = {
  async create(server, filename) {
    const row = toRow(server);
    if (volumesOf(row).length === 0) throw new Error("This game declares nothing to back up");
    const file = fileOf({ gameServerId: row.id, filename });
    await fs.promises.mkdir(path.dirname(file), { recursive: true });

    return withHelper(row, true, async (helper) => {
      // What the game has not made yet is left out; an empty archive is an error.
      const present: string[] = [];
      for (const included of includedIn(row)) {
        const probe = await execIn(helper, ["test", "-e", path.posix.join(MOUNT_ROOT, included)]);
        if (probe.exitCode === 0) present.push(included);
      }
      if (present.length === 0) {
        throw new Error("Nothing to back up yet: the server has not written its world");
      }
      try {
        await execToFile(helper, ["tar", "-czf", "-", "-C", MOUNT_ROOT, "--", ...present], file);
        return (await fs.promises.stat(file)).size;
      } catch (err) {
        await fs.promises.rm(file, { force: true }).catch(() => {});
        throw err;
      }
    });
  },

  assertPresent: (backup) => fs.promises.access(fileOf(backup)),

  async restore(server, backup) {
    const row = toRow(server);
    await withHelper(row, false, async (helper) => {
      // Emptied first: a file that the archive lacks must not survive.
      for (const included of includedIn(row)) {
        const target = path.posix.join(MOUNT_ROOT, included);
        const isVolume = path.posix.dirname(target) === MOUNT_ROOT;
        const { exitCode, stderr } = await execIn(
          helper,
          isVolume ? ["find", target, "-mindepth", "1", "-delete"] : ["rm", "-rf", "--", target],
        );
        if (exitCode !== 0) throw new Error(`Could not clear ${included}: ${stderr.trim()}`);
      }
      // Docker takes it gzipped, and keeps owners and modes.
      await helper.putArchive(fs.createReadStream(fileOf(backup)), { path: MOUNT_ROOT });
    });
  },
};
