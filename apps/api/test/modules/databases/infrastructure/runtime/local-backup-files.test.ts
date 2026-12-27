import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { Database } from "../../../../../src/modules/databases/domain/database.entity";
import { LocalBackupFiles } from "../../../../../src/modules/databases/infrastructure/runtime/local-backup-files";

import type { DatabaseType } from "../../../../../src/modules/databases/domain/database.entity";

const h = vi.hoisted(() => ({ root: "", exec: vi.fn() }));
vi.mock("../../../../../src/shared/infrastructure/docker/docker-for-server", () => ({
  getDockerForServer: async () => ({ docker: { execInContainer: h.exec } }),
}));
vi.mock("fs", async (orig) => {
  const actual = await orig<typeof import("fs")>();
  const moved = (path: unknown) =>
    typeof path === "string" ? path.replace("/var/backups/deploykit", h.root) : path;
  const names = ["existsSync", "mkdirSync", "readdirSync", "renameSync", "rmSync"] as const;
  const redirected = Object.fromEntries(
    [...names, "statSync" as const, "unlinkSync" as const].map((name) => [
      name,
      (...args: unknown[]) => (actual[name] as any)(...args.map(moved)),
    ]),
  );
  return { ...actual, ...redirected, default: { ...actual, ...redirected } };
});

h.root = fs.mkdtempSync(join(tmpdir(), "dk-backups-"));
afterAll(() => fs.rmSync(h.root, { recursive: true, force: true }));

const files = new LocalBackupFiles();
const create = (type: DatabaseType = "postgresql", name = "main") => {
  const database = Database.create(
    { projectId: "p", name, type },
    { port: 1, version: "1" },
    "sealed",
  );
  database.provisionedIn("c1");
  return database;
};
const writeOutput = (_id: string, _argv: string[], { outputFile }: { outputFile: string }) => {
  fs.writeFileSync(outputFile.replace("/var/backups/deploykit", h.root), "dump");
};

beforeEach(() => {
  fs.rmSync(join(h.root, "main"), { recursive: true, force: true });
  h.exec.mockReset().mockImplementation(async (...args: Parameters<typeof writeOutput>) => {
    writeOutput(...args);
  });
});

describe("LocalBackupFiles", () => {
  it.each<[DatabaseType, RegExp]>([
    ["postgresql", /^main_.*\.sql\.gz$/],
    ["mongodb", /^main_.*\.archive\.gz$/],
    ["mysql", /^main_.*\.sql\.gz$/],
    ["mariadb", /^main_.*\.sql\.gz$/],
    ["redis", /^main_.*\.rdb$/],
  ])("backs up a %s", async (type, name) => {
    const database = create(type);
    const filename = await files.create(database);
    expect(filename).toMatch(name);
    expect(await files.list(database)).toMatchObject([{ filename, size: 4 }]);
    expect(h.exec.mock.calls[0]![0]).toBe("c1");
  });

  it("leaves nothing that looks like a backup when it fails", async () => {
    h.exec.mockImplementation(async (...args: Parameters<typeof writeOutput>) => {
      writeOutput(...args);
      throw new Error("mysqldump: not found");
    });
    await expect(files.create(create("mariadb"))).rejects.toThrow("mysqldump: not found");
    expect(fs.readdirSync(join(h.root, "main"))).toEqual([]);
  });

  it("does not list one still being made", async () => {
    fs.mkdirSync(join(h.root, "main"));
    fs.writeFileSync(join(h.root, "main", "main_1.sql.gz.partial"), "ha");
    expect(await files.list(create())).toEqual([]);
  });

  it("refuses a name that leads elsewhere, or a database without a container", async () => {
    await expect(files.create(create("redis", "../x"))).rejects.toThrow("cannot name");
    const idle = new Database({ ...create().toState(), containerId: null });
    await expect(files.create(idle)).rejects.toThrow("no running container");
    expect(h.exec).not.toHaveBeenCalled();
  });

  it("deletes only the ones past the retention", async () => {
    const database = create();
    const kept = await files.create(database);
    const old = join(h.root, "main", "old.sql.gz");
    fs.writeFileSync(old, "old");
    const date = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    fs.utimesSync(old, date, date);
    await files.prune(database);
    expect(fs.readdirSync(join(h.root, "main"))).toEqual([kept]);
  });
});
