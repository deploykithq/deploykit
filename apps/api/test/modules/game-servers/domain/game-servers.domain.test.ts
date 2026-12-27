import { describe, expect, it } from "vitest";

import { craft } from "../application/in-memory";
import { splitSecrets } from "../../../../src/modules/game-servers/domain/game";
import { assertDeletable, assertRestorable, createBackup } from "../../../../src/modules/game-servers/domain/game-backup";
import { GameServer } from "../../../../src/modules/game-servers/domain/game-server.entity";
import { refusalAfter } from "../../../../src/modules/game-servers/domain/safety-backup";
import { createMod, newestVersion, pickVersion } from "../../../../src/modules/game-servers/domain/mod";

import type { ModFilter, ModProject, ModSource, ModVersion } from "../../../../src/modules/game-servers/domain/mod";

const input = {
  projectId: "p",
  serverId: null,
  name: "mine",
  game: craft,
  config: { motd: "hi" },
  secretConfig: "sealed",
  memoryMb: 2048,
  cpuMillicores: 500,
  modpack: null,
  ports: [],
  start: false,
};
const inStatus = (status: string) =>
  new GameServer({ ...GameServer.create(input).toState(), status });

describe("GameServer", () => {
  it("keeps the definition it was created from", () => {
    expect(GameServer.create(input).toState()).toMatchObject({
      gameId: "craft",
      specVersion: "1",
      spec: craft,
      status: "idle",
      containerId: null,
      backupEnabled: false,
    });
    expect(GameServer.create({ ...input, start: true }).status).toBe("provisioning");
  });

  it("never has less memory than its game needs", () => {
    const message = "Craft needs at least 1024 MB of memory";
    expect(() => GameServer.create({ ...input, memoryMb: 1023 })).toThrow(message);
    const server = GameServer.create(input);
    expect(() => server.configure({ memoryMb: 1023, config: {} })).toThrow(message);
    expect(server.config).toEqual({ motd: "hi" });
  });

  it("changes only the settings it is given", () => {
    const server = GameServer.create(input);
    server.configure({ memoryMb: undefined, cpuMillicores: null });
    expect(server.toState()).toMatchObject({ memoryMb: 2048, cpuMillicores: null });
  });

  it("follows the game's image and nothing else of its definition", () => {
    const server = GameServer.create(input);
    const before = server.copy();
    server.followImage("craft:2");
    expect(server.game).toEqual({ ...craft, image: "craft:2" });
    expect(before.game).toBe(craft);
    expect(craft.image).toBe("craft:1");
  });

  it("needs a schedule for scheduled backups", () => {
    const server = GameServer.create(input);
    expect(() => server.planBackups({ enabled: true, cron: null, retention: 1 })).toThrow(
      "A schedule is required",
    );
    server.planBackups({ enabled: false, cron: null, retention: 1 });
    expect(server.toState().backupRetention).toBe(1);
  });

  it.each(["provisioning", "restoring", "regenerating"])("is busy while %s", (status) => {
    expect(() => inStatus(status).assertNotBusy()).toThrow(`The server is ${status}`);
  });

  it.each(["idle", "running", "stopped", "error"])("is not busy when %s", (status) => {
    expect(() => inStatus(status).assertNotBusy()).not.toThrow();
    expect(() => inStatus(status).assertCanRestore()).not.toThrow();
  });
});

describe("a backup", () => {
  it("can be restored if it worked, and deleted once it has ended", () => {
    const backup = createBackup("s", "manual", "u");
    const as = (status: string) => ({ ...backup, status });
    expect(() => assertRestorable(as("success"))).not.toThrow();
    for (const status of ["queued", "running", "failed"]) {
      expect(() => assertRestorable(as(status))).toThrow("Backup not found");
    }
    expect(() => assertRestorable(null)).toThrow("Backup not found");
    expect(() => assertDeletable(as("failed"))).not.toThrow();
    expect(() => assertDeletable(as("running"))).toThrow("still in progress");
    expect(() => assertDeletable(as("queued"))).toThrow("still in progress");
  });
});

it("a job goes on only after a good safety backup, or if there was nothing to lose", () => {
  const refusal = (status: string, error: string | null = null) =>
    refusalAfter({ status, error }, "the world was not deleted");
  expect(refusal("success")).toBeNull();
  expect(refusal("failed", "Nothing to back up yet: no world")).toBeNull();
  expect(refusal("failed", "disk full")).toBe(
    "The safety backup failed, so the world was not deleted: disk full",
  );
  expect(refusal("running")).toMatch(/unknown error$/);
});

describe("mods", () => {
  const version = (id: string, type: ModVersion["type"] = "release"): ModVersion => ({
    id,
    label: "v".repeat(300),
    gameVersions: [],
    loaders: [],
    publishedAt: "",
    type,
  });
  const filter: ModFilter = { loaders: ["fabric"], kind: "mod", gameVersion: "1.21" };
  const project = (source: ModSource): ModProject => ({
    source,
    projectId: "a",
    slug: null,
    name: "A",
    summary: "",
    iconUrl: null,
    author: null,
    downloads: 0,
    url: "",
    kind: "mod",
    installable: true,
  });

  it("prefer the newest release, or the newest there is", () => {
    expect(newestVersion([version("3", "beta"), version("2"), version("1")])?.id).toBe("2");
    expect(newestVersion([version("3", "beta"), version("2", "alpha")])?.id).toBe("3");
    expect(() => pickVersion([], undefined, "A", filter)).toThrow(
      "No version of A works with fabric 1.21",
    );
    expect(() => pickVersion([version("1")], "9", "A", filter)).toThrow("does not fit");
  });

  it("are pinned to a version, except from the Workshop", () => {
    const create = (source: ModSource) =>
      createMod("s", project(source), version("7"), "plugin", "u");
    expect(create("modrinth")).toMatchObject({ kind: "plugin", versionId: "7", enabled: true });
    expect(create("modrinth").versionLabel).toHaveLength(200);
    expect(create("steam-workshop").versionId).toBeNull();
  });
});

it("tells secret settings from the others", () => {
  expect(splitSecrets(craft, { motd: "a", password: "b" })).toEqual({
    config: { motd: "a" },
    secrets: { password: "b" },
  });
});
