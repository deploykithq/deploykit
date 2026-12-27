import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  gameServerMods,
  gameServerPorts,
  gameServers,
  projects,
} from "../../../../../src/db/schema/index";
import { createTestDb } from "../../../../support/test-db";
import { craft } from "../../application/in-memory";
import { GameServer } from "../../../../../src/modules/game-servers/domain/game-server.entity";
import { DrizzleGameServerRepository } from "../../../../../src/modules/game-servers/infrastructure/persistence/drizzle-game-server.repository";
import { DrizzleModRepository } from "../../../../../src/modules/game-servers/infrastructure/persistence/drizzle-mod.repository";

import type { DB } from "../../../../../src/db/index";
import type { Mod } from "../../../../../src/modules/game-servers/domain/mod";

/** What takes two people at once, which the contract test cannot show. */

let db: DB;
let close: () => Promise<void>;
let projectId: string;
let repository: DrizzleGameServerRepository;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
}, 60_000);
afterAll(() => close?.());

const create = (name: string, hostPort: number) =>
  GameServer.create({
    projectId,
    serverId: null,
    name,
    game: craft,
    config: {},
    secretConfig: null,
    memoryMb: 2048,
    cpuMillicores: null,
    modpack: null,
    ports: [{ name: "game", protocol: "udp", containerPort: 1, hostPort }],
    start: false,
  });
const portsOf = async (id: string) =>
  (await db.select().from(gameServerPorts).where(eq(gameServerPorts.gameServerId, id))).map(
    (port) => port.hostPort,
  );

beforeEach(async () => {
  await db.delete(projects);
  const [project] = await db.insert(projects).values({ name: "p" }).returning();
  projectId = project!.id;
  repository = new DrizzleGameServerRepository(db);
});

describe("DrizzleGameServerRepository", () => {
  it("gives back what it stored", async () => {
    const server = create("a", 1000);
    await repository.save(server);
    expect((await repository.findById(server.id))!.toState()).toEqual(server.toState());
  });

  it("does not undo what someone else changed meanwhile", async () => {
    const server = create("a", 1000);
    await repository.save(server);
    const [one, other] = [
      (await repository.findById(server.id))!,
      (await repository.findById(server.id))!,
    ];
    one.configure({ memoryMb: 4096 });
    other.planBackups({ enabled: true, cron: "0 4 * * *", retention: 2 });
    await repository.save(one);
    // The worker, too, writes the status on its own.
    await db.update(gameServers).set({ status: "running", containerId: "c" });
    await repository.save(other);
    expect((await repository.findById(server.id))!.toState()).toMatchObject({
      memoryMb: 4096,
      backupEnabled: true,
      status: "running",
      containerId: "c",
    });
  });

  it("refuses a port or name taken in the meantime, and stores nothing", async () => {
    const taken = create("a", 1000);
    await repository.save(taken);
    const conflict = { code: "CONFLICT", message: expect.stringContaining("just taken") };
    const samePort = create("b", 1000);
    await expect(repository.save(samePort)).rejects.toMatchObject(conflict);
    await expect(repository.save(create("a", 1001))).rejects.toMatchObject(conflict);
    expect(await db.select().from(gameServers)).toHaveLength(1);

    const other = create("c", 1002);
    await repository.save(other);
    other.configure({ memoryMb: 4096, ports: taken.ports });
    await expect(repository.save(other)).rejects.toMatchObject(conflict);
    expect(await portsOf(other.id)).toEqual([1002]);
    expect((await repository.findById(other.id))!.toState().memoryMb).toBe(2048);
  });

  it("does not bring back a deleted server", async () => {
    const server = create("a", 1000);
    await repository.save(server);
    await repository.delete(server.id);
    await expect(repository.save(server)).rejects.toThrow("does not exist");
    expect(await portsOf(server.id)).toEqual([]);
  });
});

describe("DrizzleModRepository", () => {
  it("adds a mod with what it requires, all or nothing", async () => {
    const server = create("a", 1000);
    await repository.save(server);
    const mods = new DrizzleModRepository(db);
    const mod = (projectId: string): Mod => ({
      id: crypto.randomUUID(),
      gameServerId: server.id,
      source: "steam-workshop",
      projectId,
      slug: null,
      name: projectId,
      iconUrl: null,
      kind: "mod",
      versionId: null,
      versionLabel: null,
      enabled: true,
      addedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const names = async () => (await mods.listOf(server.id)).map((m) => m.name);

    await mods.add(mod("x"), { missing: [], disabled: [] });
    // Someone else added `x` since: it is left out, not an error.
    const { added } = await mods.add(mod("y"), { missing: [mod("x"), mod("z")], disabled: [] });
    expect(added.map((m) => m.name)).toEqual(["z"]);
    expect(await names()).toEqual(["x", "y", "z"]);

    await expect(mods.add(mod("y"), { missing: [mod("w")], disabled: [] })).rejects.toMatchObject({
      code: "CONFLICT",
      message: "y is already on this server",
    });
    expect(await names()).toEqual(["x", "y", "z"]);
    expect(await db.select().from(gameServerMods)).toHaveLength(3);
  });
});
