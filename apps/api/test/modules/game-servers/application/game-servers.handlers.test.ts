import { beforeEach, describe, expect, it } from "vitest";

import { actorWithRole, InMemoryAuditLog } from "../../../shared/application/in-memory";
import { GameServer } from "../../../../src/modules/game-servers/domain/game-server.entity";
import { BackupLauncher } from "../../../../src/modules/game-servers/application/backup-launcher";
import { ApplyModsCommand } from "../../../../src/modules/game-servers/application/commands/apply-mods.command";
import { ApplyModsHandler } from "../../../../src/modules/game-servers/application/commands/apply-mods.handler";
import { CreateGameServerCommand } from "../../../../src/modules/game-servers/application/commands/create-game-server.command";
import { CreateGameServerHandler } from "../../../../src/modules/game-servers/application/commands/create-game-server.handler";
import { RegenerateWorldCommand } from "../../../../src/modules/game-servers/application/commands/regenerate-world.command";
import { RegenerateWorldHandler } from "../../../../src/modules/game-servers/application/commands/regenerate-world.handler";
import { UpdateGameServerCommand } from "../../../../src/modules/game-servers/application/commands/update-game-server.command";
import { UpdateGameServerHandler } from "../../../../src/modules/game-servers/application/commands/update-game-server.handler";
import { GameServerAudit } from "../../../../src/modules/game-servers/application/game-server-audit";
import { GameServerFinder, mayChangeCode } from "../../../../src/modules/game-servers/application/game-server-finder";
import {
  anySettings,
  craft,
  FixedGameServerAccess,
  InMemoryGameBackupRepository,
  InMemoryGameServerRepository,
  readableSecrets,
  RecordingJobs,
  RecordingRuntime,
  roomyHost,
} from "./in-memory";

import type { ProjectRole } from "../../../../src/shared/domain/project-role";
import type { GameCatalog } from "../../../../src/modules/game-servers/domain/game-catalog";
import type { ModCatalog } from "../../../../src/modules/game-servers/domain/mod-catalog";

/** No database, no tRPC, no mocks: a handler and in-memory ports. */

let servers: InMemoryGameServerRepository;
let runtime: RecordingRuntime;
let jobs: RecordingJobs;
let launcher: BackupLauncher;
let log: InMemoryAuditLog;
let audit: GameServerAudit;
let mine: GameServer;

const actor = actorWithRole("operator");
const games: GameCatalog = {
  list: async () => [],
  find: async (id) => (id === "craft" ? craft : null),
  refresh: async () => ({ cleared: 0 }),
};
const finderFor = (role: ProjectRole | null) =>
  new GameServerFinder(new FixedGameServerAccess(role), servers);
const stored = () => servers.rows.get(mine.id)!;
const store = async (containerId: string | null) => {
  mine = new GameServer({
    ...GameServer.create({
      projectId: "p",
      serverId: null,
      name: "mine",
      game: craft,
      config: { motd: "old" },
      secretConfig: '{"password":"old"}',
      memoryMb: 2048,
      cpuMillicores: null,
      modpack: null,
      ports: [{ name: "game", protocol: "udp", containerPort: 1000, hostPort: 1000 }],
      start: false,
    }).toState(),
    containerId,
  });
  await servers.save(mine);
};

beforeEach(async () => {
  servers = new InMemoryGameServerRepository();
  runtime = new RecordingRuntime();
  jobs = new RecordingJobs();
  launcher = new BackupLauncher(new InMemoryGameBackupRepository(), jobs);
  log = new InMemoryAuditLog();
  audit = new GameServerAudit(log);
  await store("c1");
});

describe("GameServerFinder", () => {
  it("does not say whether a server exists to whoever has no role", async () => {
    await expect(finderFor(null).find(actor, mine.id, "view")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(finderFor("admin").find(actor, "other", "view")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("asks for the level of what is done", async () => {
    const allowed = async (role: ProjectRole) => {
      const levels: string[] = [];
      for (const level of ["view", "operate", "secrets", "admin"] as const) {
        await finderFor(role)
          .find(actor, mine.id, level)
          .then(() => levels.push(level))
          .catch((err) => expect(err.code).toBe("FORBIDDEN"));
      }
      return levels;
    };
    expect(await allowed("viewer")).toEqual(["view"]);
    expect(await allowed("operator")).toEqual(["view", "operate", "secrets"]);
    expect(await allowed("admin")).toEqual(["view", "operate", "secrets", "admin"]);
  });

  it("takes both roles to change code", () => {
    expect(mayChangeCode(actorWithRole("operator"), "operator")).toBe(true);
    expect(mayChangeCode(actorWithRole("viewer"), "admin")).toBe(false);
    expect(mayChangeCode(actorWithRole("operator"), "viewer")).toBe(false);
  });
});

describe("CreateGameServerHandler", () => {
  const create = (values: Record<string, string>, ports?: Record<string, number>) =>
    new CreateGameServerHandler(
      new FixedGameServerAccess("operator"),
      servers,
      games,
      anySettings,
      {} as ModCatalog,
      roomyHost,
      readableSecrets,
      runtime,
      audit,
    ).execute(
      new CreateGameServerCommand(actor, {
        projectId: "p",
        name: "new",
        gameId: "craft",
        values,
        ports,
        memoryMb: 2048,
        start: true,
      }),
    );

  it("stores it before starting it, with its secrets sealed", async () => {
    const { id, generatedSecrets } = await create({ motd: "hi" });
    expect(servers.rows.get(id)).toMatchObject({
      image: "craft:1-resolved",
      config: { motd: "hi" },
      secretConfig: '{"password":"generated"}',
      status: "provisioning",
    });
    expect(generatedSecrets).toEqual({ password: "generated" });
    expect(runtime.calls).toEqual(["provision new"]);
  });

  it("does not repeat a secret the user chose", async () => {
    expect((await create({ password: "mine" })).generatedSecrets).toEqual({});
    expect(JSON.stringify(log.entries)).not.toContain("mine");
  });

  it("leaves nothing behind if a port is taken", async () => {
    await expect(create({}, { game: 666 })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(servers.rows.size).toBe(1);
    expect(runtime.calls).toEqual([]);
    expect(log.entries).toEqual([]);
  });
});

describe("UpdateGameServerHandler", () => {
  const update = (changes: UpdateGameServerCommand["changes"]) =>
    new UpdateGameServerHandler(
      finderFor("operator"),
      servers,
      anySettings,
      roomyHost,
      readableSecrets,
      runtime,
      audit,
    ).execute(new UpdateGameServerCommand(actor, mine.id, changes));

  it("stops the old container with the password it still runs with", async () => {
    await update({ values: { password: "new" } });
    expect(runtime.calls).toEqual(['rebuild {"password":"old"} as {"password":"new"}']);
    expect(stored().config).toEqual({ motd: "old" });
    expect(log.entries[0]!.metadata).toMatchObject({ keys: ["password"] });
  });

  it("keeps the ports that were not chosen again", async () => {
    await update({ ports: { game: 1200 } });
    expect(stored().ports).toMatchObject([{ hostPort: 1200 }]);
    await update({ ports: {} });
    expect(stored().ports).toMatchObject([{ hostPort: 1200 }]);
  });

  it("changes nothing if any of it is refused", async () => {
    const before = stored();
    await expect(update({ memoryMb: 4096, ports: { game: 666 } })).rejects.toThrow("666");
    expect(stored()).toEqual(before);
    expect(runtime.calls).toEqual([]);
  });
});

describe("RegenerateWorldHandler", () => {
  const regenerate = () =>
    new RegenerateWorldHandler(
      finderFor("operator"),
      servers,
      {
        describe: async () => ({}),
        settingsFor: async () => ({ seed: "s" }),
        isDeclared: async () => true,
        clear: async () => {},
      },
      runtime,
      launcher,
      jobs,
      audit,
    ).execute(new RegenerateWorldCommand(actor, mine.id, {}));

  it("never deletes a world without a backup ahead", async () => {
    expect(await regenerate()).toEqual({ queued: true, appliesOnStart: false });
    expect(jobs.queued).toEqual(["backup pre-regenerate", "world after pre-regenerate"]);
    expect(runtime.calls).toEqual(["status regenerating"]);
    expect(stored().config).toEqual({ motd: "old" });
  });

  it("has nothing to back up before the first start", async () => {
    await store(null);
    expect(await regenerate()).toEqual({ queued: false, appliesOnStart: true });
    expect(jobs.queued).toEqual([]);
    expect(stored().config).toEqual({ motd: "old", seed: "s" });
  });
});

describe("ApplyModsHandler", () => {
  const apply = (destructive: boolean, safetyBackup: boolean) =>
    new ApplyModsHandler(
      finderFor("operator"),
      { pendingChanges: async () => ({ pending: true, destructive }) } as unknown as ModCatalog,
      launcher,
      jobs,
      audit,
    ).execute(new ApplyModsCommand(actor, mine.id, safetyBackup));

  it.each([
    [false, false, ["mods after undefined"]],
    [false, true, ["backup pre-mods", "mods after pre-mods"]],
    [true, false, ["backup pre-mods", "mods after pre-mods"]],
  ])("destructive: %s, backup asked: %s", async (destructive, asked, queued) => {
    expect(await apply(destructive, asked)).toMatchObject({ safetyBackup: destructive || asked });
    expect(jobs.queued).toEqual(queued);
  });
});
