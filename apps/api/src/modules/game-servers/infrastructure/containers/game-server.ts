import * as fs from "fs";
import * as path from "path";
import { eq } from "drizzle-orm";

import {
  CONTRACT_STOP_MARGIN_SEC,
  contractPortEnv,
  contractVarEnv,
  type GameSpecT,
} from "@deploykit/shared";

import { db } from "../../../../db/index";
import { gameServers, gameServerPorts } from "../../../../db/schema/index";
import { docker } from "../../../../shared/infrastructure/docker/docker-daemon";
import { GAME_HARDENING, GAME_NETWORK } from "./game-isolation";
import { emitServiceStatus } from "../../../../shared/infrastructure/realtime/socket";
import { DomainError } from "../../../../shared/domain/errors";
import { decryptEnvVars } from "../../../../shared/infrastructure/security/encryption";

import { getDockerForServer } from "../../../../shared/infrastructure/docker/docker-for-server";
import { forgetConsole, isRunning, sendConsoleCommand } from "./game-console";
import { loadModEnv } from "../catalogues/game-mods";
import { modEnvForProvision, snapshotModEnv } from "../catalogues/game-mods-env";
import { substitute } from "../../../../shared/infrastructure/registry/template-variables";

import type { GameServerT, GameServerPortT } from "../../../../db/schema/index";

/**
 * Game servers: one container per server, built from a game definition.
 *
 * Every container, volume and helper is named `dk-gs-<name>…`. The `gs`
 * keeps them apart from databases and stacks, which use `dk-<name>`: a game
 * server called "postgres" must not collide with a database called the same.
 *
 * v1 runs game servers on the local daemon only. The console, file manager
 * and backups talk to dockerode directly; `server_id` is kept so remote
 * servers can be added without a migration.
 */

/** Where a game server's ports are recorded, until remote servers exist. */
const LOCAL_SERVER_KEY = "local";



/** Docker image reference, checked after `${var}` substitution. */
const IMAGE_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._\-/:@]{0,499}$/;

/** Backups live beside the database ones; `@` cannot start a database name. */
const GAME_BACKUP_ROOT = "/var/backups/deploykit/@games";

const gameContainerName = (name: string) => `dk-gs-${name}`;
const gameVolumeName = (name: string, volume: string) => `dk-gs-${name}-${volume}`;
const gameBackupDir = (id: string) => path.posix.join(GAME_BACKUP_ROOT, id);

type GameServerErrorCodeT = "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT";

/** A failure worth showing a user. */
class GameServerError extends DomainError {
  constructor(code: GameServerErrorCodeT, message: string) {
    super(code, message);
    this.name = "GameServerError";
  }
}

const readSecrets = (row: Pick<GameServerT, "secretConfig">): Record<string, string> =>
  row.secretConfig ? decryptEnvVars(row.secretConfig) : {};

/** Every variable's value, plain and secret, by key. */
const allValues = (row: Pick<GameServerT, "config" | "secretConfig">) => ({
  ...row.config,
  ...readSecrets(row),
});

interface PortRowI {
  name: string;
  protocol: "tcp" | "udp";
  containerPort: number;
  hostPort: number;
}

/**
 * The values `${name}` may reference: the user's, plus DeployKit's built-ins.
 * A declared variable with no stored value (an optional field left blank)
 * resolves to "" rather than failing the whole container.
 */
const substitutionValues = (
  row: Pick<GameServerT, "name" | "memoryMb"> & { spec: Pick<GameSpecT, "variables"> },
  values: Record<string, string>,
  ports: PortRowI[],
): Record<string, string> => ({
  ...Object.fromEntries(row.spec.variables.map((v) => [v.key, ""])),
  ...values,
  dk_server_name: row.name,
  dk_memory_mb: String(row.memoryMb),
  dk_heap_mb: String(Math.floor(row.memoryMb * 0.75)),
  ...Object.fromEntries(ports.map((p) => [`dk_port_${p.name}`, String(p.hostPort)])),
});

/**
 * The inputs DeployKit owes an image that follows the game image contract:
 * every variable as `DK_VAR_<KEY>`, every port as the number to listen on
 * inside the container (the host port for `matchHost`), and a stop timeout
 * that leaves Docker time for the supervisor's own SIGTERM and SIGKILL.
 */
const contractEnv = (
  row: Pick<GameServerT, "name" | "memoryMb"> & { spec: GameSpecT },
  values: Record<string, string>,
  ports: PortRowI[],
): Record<string, string> => ({
  DK_SERVER_NAME: row.name,
  DK_MEMORY_MB: String(row.memoryMb),
  DK_HEAP_MB: String(Math.floor(row.memoryMb * 0.75)),
  DK_STOP_TIMEOUT: String(row.spec.stop.timeoutSec - CONTRACT_STOP_MARGIN_SEC),
  ...Object.fromEntries(ports.map((p) => [contractPortEnv(p.name), String(p.containerPort)])),
  ...Object.fromEntries(row.spec.variables.map((v) => [contractVarEnv(v.key), values[v.key] ?? ""])),
});

const resolveImage = (spec: GameSpecT, values: Record<string, string>): string => {
  const image = substitute(spec.image, values);
  if (!IMAGE_REGEX.test(image)) {
    throw new GameServerError("BAD_REQUEST", `"${image}" is not a valid image reference`);
  }
  return image;
};

/**
 * Everything `createAndStart` needs, derived from the row alone. Pure, so the
 * invariants (labels, stdin without TTY, secrets only in Env) are testable.
 */
const buildContainerSpec = (
  row: Pick<
    GameServerT,
    "id" | "name" | "projectId" | "gameId" | "spec" | "memoryMb" | "cpuMillicores"
  >,
  values: Record<string, string>,
  ports: PortRowI[],
  /** Rendered by game-mods: mod lists, the modpack's env, a CurseForge key. */
  modEnv: Record<string, string> = {},
) => {
  const spec = row.spec;
  const subst = substitutionValues(row, values, ports);

  const env: Record<string, string> = spec.contract ? contractEnv(row, values, ports) : {};
  for (const [key, value] of Object.entries(spec.env)) env[key] = substitute(value, subst);
  for (const port of spec.ports) {
    const allocated = ports.find((p) => p.name === port.name);
    if (port.env && allocated) env[port.env] = String(allocated.hostPort);
  }
  // After the game's own env: a modpack's TYPE replaces the server type.
  Object.assign(env, modEnv);

  return {
    name: gameContainerName(row.name),
    image: resolveImage(spec, subst),
    env: Object.entries(env).map(([k, v]) => `${k}=${v}`),
    ...(spec.command ? { command: spec.command.map((c) => substitute(c, subst)) } : {}),
    ports: ports.map((p) => ({
      host: p.hostPort,
      container: p.containerPort,
      protocol: p.protocol,
    })),
    volumes: spec.volumes.map((v) => `${gameVolumeName(row.name, v.name)}:${v.path}`),
    networkName: GAME_NETWORK,
    exclusiveNetwork: true,
    ...GAME_HARDENING,
    labels: {
      "deploykit.managed": "true",
      "deploykit.type": "game_server",
      "deploykit.project": row.projectId,
      "deploykit.service": row.id,
      "deploykit.game": row.gameId,
    },
    restartPolicy: "unless-stopped",
    openStdin: spec.console.method === "stdin",
    ...(spec.stop.signal ? { stopSignal: spec.stop.signal } : {}),
    stopTimeout: spec.stop.timeoutSec,
    memoryMb: row.memoryMb,
    ...(row.cpuMillicores ? { cpuMillicores: row.cpuMillicores } : {}),
  };
};

const loadPorts = async (gameServerId: string): Promise<GameServerPortT[]> =>
  db.query.gameServerPorts.findMany({
    where: eq(gameServerPorts.gameServerId, gameServerId),
  });

const setStatus = async (id: string, status: string, extra: Partial<GameServerT> = {}) => {
  await db
    .update(gameServers)
    .set({ status, statusMessage: null, updatedAt: new Date(), ...extra })
    .where(eq(gameServers.id, id));
  emitServiceStatus(id, status);
};

/**
 * Refuse to touch a container that has our name but is not ours.
 *
 * Application names are free-form, so an app called "gs-mc" runs as
 * `dk-gs-mc` — the name game server "mc" would use. `createAndStart` removes
 * any container with the target name, so without this check provisioning
 * would delete someone else's service.
 */
const assertNameIsOurs = async (name: string, gameServerId: string): Promise<void> => {
  try {
    const info = await docker.getContainer(name).inspect();
    if (info.Config?.Labels?.["deploykit.service"] !== gameServerId) {
      throw new GameServerError(
        "CONFLICT",
        `A container named "${name}" already exists and belongs to another service. Rename the game server.`,
      );
    }
  } catch (err: any) {
    if (err instanceof GameServerError) throw err;
    // 404: the name is free.
  }
};

/**
 * Create (or replace) the server's container and start it.
 *
 * `mods: "current"` builds it with the mod list as it is now — only the
 * apply-mods job asks for that, after its safety backup. Every other rebuild
 * keeps the mods that were applied last, so a settings change cannot roll
 * out pending (possibly destructive) mod changes on the side.
 */
const provisionGameContainer = async (
  row: GameServerT,
  { mods: modsMode = "applied" }: { mods?: "current" | "applied" } = {},
): Promise<string> => {
  const ports = await loadPorts(row.id);
  const mods = await loadModEnv(row);
  const modEnv = modEnvForProvision(mods, row.appliedModEnv, modsMode);
  const opts = buildContainerSpec(row, allValues(row), ports, modEnv);
  try {
    await assertNameIsOurs(opts.name, row.id);
  } catch (err: any) {
    await setStatus(row.id, "error", { statusMessage: err.message });
    throw err;
  }

  forgetConsole(row.containerId);
  const { docker: local } = await getDockerForServer(null);
  try {
    const containerId = await local.createAndStart(opts);
    await setStatus(row.id, "running", {
      containerId,
      image: opts.image,
      appliedModEnv:
        modsMode === "current" || !row.appliedModEnv ? snapshotModEnv(mods) : row.appliedModEnv,
    });
    return containerId;
  } catch (err: any) {
    const raw = String(err?.message ?? err);
    const error = /port is already allocated|address already in use/i.test(raw)
      ? new GameServerError(
          "CONFLICT",
          "A host port of this server is taken by something outside DeployKit. Change the port in Settings.",
        )
      : err;
    await setStatus(row.id, "error", { statusMessage: String(error?.message ?? error) });
    throw error;
  }
};

/**
 * Provision without holding the request open: pulling a game image can take
 * minutes. The row reads `provisioning` meanwhile, then `running` or `error`
 * with the reason in `status_message`.
 */
const provisionInBackground = (row: GameServerT): void => {
  void setStatus(row.id, "provisioning")
    .then(() => provisionGameContainer(row))
    .catch((err) => {
      console.error(`[games] Provisioning ${row.name} failed: ${err?.message ?? err}`);
    });
};

/** Throws when the server is meant to run somewhere other than this host. */
const assertLocal = async (serverId: string | null | undefined) => {
  if (!serverId) return;
  const { isRemote } = await getDockerForServer(serverId);
  if (isRemote) {
    throw new GameServerError(
      "BAD_REQUEST",
      "Game servers run on the local server in this version",
    );
  }
};

const startGameServer = async (row: GameServerT): Promise<{ provisioned: boolean }> => {
  if (row.containerId) {
    try {
      await docker.getContainer(row.containerId).start();
      await setStatus(row.id, "running");
      return { provisioned: false };
    } catch (err: any) {
      if (err?.statusCode === 304) {
        await setStatus(row.id, "running");
        return { provisioned: false };
      }
      if (err?.statusCode !== 404) throw err;
      // The container is gone (pruned, or removed by hand): build it again.
    }
  }
  provisionInBackground(row);
  return { provisioned: true };
};

const waitForExit = async (containerId: string, timeoutSec: number) => {
  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    if (!(await isRunning(containerId))) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
};

/**
 * Stop the server gracefully.
 *
 * A game with a `stop.command` is asked to shut down through its console
 * first, so it saves the world itself. With `unless-stopped` an exit Docker
 * did not cause would be restarted, so the restart policy is lifted for the
 * duration and put back afterwards.
 */
const stopContainerGracefully = async (row: GameServerT): Promise<void> => {
  if (!row.containerId) return;
  const container = docker.getContainer(row.containerId);
  const timeoutSec = row.spec.stop.timeoutSec;

  if (
    row.spec.stop.command &&
    row.spec.console.method !== "none" &&
    (await isRunning(row.containerId))
  ) {
    await container.update({ RestartPolicy: { Name: "no" } } as any).catch(() => {});
    try {
      await sendConsoleCommand(row, row.spec.stop.command);
      await waitForExit(row.containerId, timeoutSec);
    } catch {
      // Fall back to a signal below.
    } finally {
      await container
        .update({ RestartPolicy: { Name: "unless-stopped" } } as any)
        .catch(() => {});
    }
  }

  await container.stop({ t: timeoutSec }).catch((err: any) => {
    if (err?.statusCode !== 304 && err?.statusCode !== 404) throw err;
  });
  forgetConsole(row.containerId);
};

const stopGameServer = async (row: GameServerT): Promise<void> => {
  await stopContainerGracefully(row);
  await setStatus(row.id, "stopped");
};

const restartGameServer = async (row: GameServerT): Promise<void> => {
  await stopContainerGracefully(row);
  await startGameServer(row);
};

/**
 * Rebuild the container from the row as it is now (settings, mods), keeping
 * it stopped if it was stopped. A server never provisioned is left alone: its
 * first start picks everything up.
 */
const recreateGameServer = async (
  row: GameServerT,
  next: GameServerT = row,
  mods: "current" | "applied" = "applied",
): Promise<{ restarted: boolean }> => {
  if (!row.containerId) return { restarted: false };
  const wasRunning = await isRunning(row.containerId);
  await stopContainerGracefully(row);
  const containerId = await provisionGameContainer(next, { mods });
  if (!wasRunning) {
    await docker.getContainer(containerId).stop({ t: next.spec.stop.timeoutSec }).catch(() => {});
    await setStatus(row.id, "stopped");
  }
  return { restarted: wasRunning };
};

/** Containers DeployKit started on a server's behalf (file manager, backups). */
const removeHelpers = async (gameServerId: string): Promise<void> => {
  const helpers = await docker
    .listContainers({ all: true, filters: { label: [`deploykit.owner=${gameServerId}`] } })
    .catch(() => []);
  await Promise.all(
    helpers.map((h) => docker.getContainer(h.Id).remove({ force: true }).catch(() => {})),
  );
};

/**
 * Remove the server's containers. With `deleteData` its volumes and backups
 * go too; otherwise they are left behind, as a deleted database's volume is.
 */
const removeGameServer = async (row: GameServerT, deleteData: boolean): Promise<void> => {
  await removeHelpers(row.id);
  forgetConsole(row.containerId);

  // By label, not by name: a container that only shares the name (a
  // free-form application name) is not ours to remove.
  const owned = await docker
    .listContainers({ all: true, filters: { label: [`deploykit.service=${row.id}`] } })
    .catch(() => []);
  for (const c of owned) {
    const container = docker.getContainer(c.Id);
    await container.stop({ t: row.spec.stop.timeoutSec }).catch(() => {});
    await container.remove({ force: true }).catch(() => {});
  }

  if (deleteData) {
    for (const volume of row.spec.volumes) {
      await docker
        .getVolume(gameVolumeName(row.name, volume.name))
        .remove()
        .catch(() => {});
    }
    await fs.promises
      .rm(gameBackupDir(row.id), { recursive: true, force: true })
      .catch(() => {});
  }
};

export {
  LOCAL_SERVER_KEY,
  GAME_BACKUP_ROOT,
  gameContainerName,
  gameVolumeName,
  gameBackupDir,
  GameServerError,
  readSecrets,
  allValues,
  buildContainerSpec,
  assertLocal,
  assertNameIsOurs,
  provisionGameContainer,
  provisionInBackground,
  startGameServer,
  stopGameServer,
  restartGameServer,
  stopContainerGracefully,
  recreateGameServer,
  removeGameServer,
  removeHelpers,
  resolveImage,
  substitutionValues,
  setStatus as setGameServerStatus,
  loadPorts as loadGameServerPorts,
};
