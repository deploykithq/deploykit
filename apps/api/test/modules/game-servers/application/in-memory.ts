import { FixedProjectAccess } from "../../../shared/application/in-memory";
import { DomainError } from "../../../../src/shared/domain/errors";
import { GameServer, REPLACING_WORLD } from "../../../../src/modules/game-servers/domain/game-server.entity";

import type { ProjectRole } from "../../../../src/shared/domain/project-role";
import type { SecretBox } from "../../../../src/shared/domain/secret-box";
import type { Game } from "../../../../src/modules/game-servers/domain/game";
import type { GameBackup } from "../../../../src/modules/game-servers/domain/game-backup";
import type { GameBackupRepository } from "../../../../src/modules/game-servers/domain/game-backup.repository";
import type { GameServerState } from "../../../../src/modules/game-servers/domain/game-server.entity";
import type { GameServerAccess } from "../../../../src/modules/game-servers/domain/game-server-access";
import type { GameServerJobs } from "../../../../src/modules/game-servers/domain/game-server-jobs";
import type { GameServerRepository } from "../../../../src/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "../../../../src/modules/game-servers/domain/game-server-runtime";
import type { GameSettings } from "../../../../src/modules/game-servers/domain/game-settings";
import type { HostPorts } from "../../../../src/modules/game-servers/domain/host-ports";

/** The module's ports without a database, Docker or Redis, for unit tests. */

export const craft: Game = {
  id: "craft",
  name: "Craft",
  version: "1",
  image: "craft:1",
  variables: [
    { key: "motd", secret: false },
    { key: "password", secret: true },
  ],
  resources: { memoryMb: { min: 1024 } },
  console: { method: "stdin" },
  backup: { preCommands: ["save-off"], postCommands: ["save-on"], settleSeconds: 0 },
  mods: { sources: [{ source: "modrinth" }], directories: [] },
};

export class InMemoryGameServerRepository implements GameServerRepository {
  readonly rows = new Map<string, GameServerState>();

  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? new GameServer(row) : null;
  }

  async listReplacingWorld() {
    return [...this.rows.values()]
      .filter((row) => REPLACING_WORLD.includes(row.status))
      .map((row) => new GameServer(row));
  }

  async isNameTaken(name: string) {
    return [...this.rows.values()].some((row) => row.name === name);
  }

  async save(server: GameServer) {
    this.rows.set(server.id, server.toState());
  }

  async delete(id: string) {
    this.rows.delete(id);
  }
}

export class InMemoryGameBackupRepository implements GameBackupRepository {
  readonly rows = new Map<string, GameBackup>();

  async listOf(serverId: string) {
    return [...this.rows.values()].filter((row) => row.gameServerId === serverId);
  }

  async find(serverId: string, backupId: string) {
    const row = this.rows.get(backupId);
    return row?.gameServerId === serverId ? row : null;
  }

  async save(backup: GameBackup) {
    this.rows.set(backup.id, backup);
  }

  async delete(backupId: string) {
    this.rows.delete(backupId);
  }
}

/** Everyone has the same role on every server. */
export class FixedGameServerAccess extends FixedProjectAccess implements GameServerAccess {
  constructor(private readonly serverRole: ProjectRole | null) {
    super(serverRole);
  }

  async roleOn() {
    return this.serverRole;
  }
}

/** Remembers what it was asked, with the settings it was given. */
export class RecordingRuntime implements GameServerRuntime {
  readonly calls: string[] = [];

  async assertSupported() {}

  async assertNameIsFree() {}

  provision(server: GameServer) {
    this.calls.push(`provision ${server.name}`);
  }

  async start() {
    this.calls.push("start");
    return { provisioned: false };
  }

  async stop() {
    this.calls.push("stop");
  }

  async restart() {
    this.calls.push("restart");
  }

  async rebuild(before: GameServer, after: GameServer) {
    this.calls.push(`rebuild ${before.secretConfig} as ${after.secretConfig}`);
    return { restarted: true };
  }

  async remove() {
    this.calls.push("remove");
  }

  async build() {
    this.calls.push("build");
  }

  async halt() {
    this.calls.push("halt");
  }

  running = true;

  async isRunning() {
    return this.running;
  }

  async statsOf() {
    return null;
  }

  async setStatus(_server: GameServer, status: string) {
    this.calls.push(`status ${status}`);
  }
}

/** Jobs in the order they would run, each with its safety backup's trigger. */
export class RecordingJobs implements GameServerJobs {
  readonly queued: string[] = [];

  async backup(backup: GameBackup) {
    this.queued.push(`backup ${backup.trigger}`);
  }

  async restore(_backup: GameBackup, safety?: GameBackup) {
    this.queued.push(`restore after ${safety?.trigger}`);
  }

  async applyMods(_id: string, safety?: GameBackup) {
    this.queued.push(`mods after ${safety?.trigger}`);
  }

  async updateImage(_id: string, safety?: GameBackup) {
    this.queued.push(`image after ${safety?.trigger}`);
  }

  async serversReplacingWorld() {
    return [];
  }

  async regenerateWorld(_id: string, safety: GameBackup) {
    this.queued.push(`world after ${safety.trigger}`);
  }
}

/** Takes any value; a new game's password is generated. */
export const anySettings: GameSettings = {
  forNew: (_game, input) => ({
    values: Object.fromEntries(Object.entries(input).map(([k, v]) => [k, String(v)])),
    generated: ("password" in input ? {} : { password: "generated" }) as Record<string, string>,
  }),
  forChange: (_game, input) =>
    Object.fromEntries(Object.entries(input).map(([k, v]) => [k, String(v)])),
  imageOf: (server) => `${server.game.image}-resolved`,
};

/** Every port is free but 666. */
export const roomyHost: HostPorts = {
  async allocate(_game, chosen) {
    const hostPort = chosen.game ?? 1000;
    if (hostPort === 666) throw new DomainError("CONFLICT", "Port 666 is already in use");
    return [{ name: "game", protocol: "udp", containerPort: 1000, hostPort }];
  },
};

/** Seals so that a test can read it. */
export const readableSecrets: SecretBox = {
  seal: (secret) => `sealed(${secret})`,
  sealEnvironment: (variables) => JSON.stringify(variables),
  openEnvironment: (sealed) => JSON.parse(sealed),
};
