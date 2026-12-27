import * as fs from "fs";
import { tmpdir } from "os";
import * as path from "path";
import { Readable } from "stream";
import Fastify from "fastify";
import jwt from "jsonwebtoken";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  apiTokens,
  auditLogs,
  gameServerBackups,
  gameServers,
  projectMembers,
  projects,
  users,
} from "../../../src/db/schema/index";

import type { FastifyInstance } from "fastify";
import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `/api/game-servers/*` promises, through real HTTP requests on a real
 * database. Written against the routes as they were before they joined this
 * module; only paths have changed since.
 */

const h = vi.hoisted(() => {
  process.env.JWT_SECRET = "secret";
  process.env.GAME_UPLOAD_MAX_BYTES = "1000";
  return { db: undefined as any, root: "", calls: [] as unknown[][], fail: null as unknown };
});

vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/shared/infrastructure/redis/redis", () => ({
  redis: {},
  isRateLimited: vi.fn(),
}));
vi.mock("../../../src/shared/infrastructure/queue/job-queue", () => ({
  createQueue: () => ({}),
}));
vi.mock("../../../src/modules/game-servers/infrastructure/containers/game-files", async (orig) => ({
  ...(await orig<typeof import("../../../src/modules/game-servers/infrastructure/containers/game-files")>()),
  uploadFile: async (
    row: any,
    volume: string,
    dir: string,
    name: string,
    size: number,
    from: any,
  ) => {
    const chunks: Buffer[] = [];
    for await (const chunk of from as Readable) chunks.push(chunk as Buffer);
    h.calls.push(["upload", row.id, volume, dir, name, size, Buffer.concat(chunks).toString()]);
    if (h.fail) throw h.fail;
  },
  downloadPath: async (row: any, volume: string, target: string) => {
    h.calls.push(["download", row.id, volume, target]);
    if (h.fail) throw h.fail;
    return { stream: Readable.from(["DATA"]), fileName: 'wörld "1".tar', size: 4, isArchive: true };
  },
}));
vi.mock("../../../src/modules/game-servers/infrastructure/containers/game-server", async (orig) => ({
  ...(await orig<typeof import("../../../src/modules/game-servers/infrastructure/containers/game-server")>()),
  gameBackupDir: (id: string) => path.join(h.root, id),
}));

let db: DB;
let close: () => Promise<void>;
let app: FastifyInstance;
let GameFilesError: typeof import("../../../src/modules/game-servers/infrastructure/containers/game-files").GameFilesError;

const MISSING = "00000000-0000-4000-8000-000000000000";
/** Global role, then project role. */
const PEOPLE = {
  outsider: ["operator", null],
  viewer: ["operator", "viewer"],
  viewerAsOperator: ["viewer", "operator"],
  operator: ["operator", "operator"],
  admin: ["admin", null],
} as const;
type Person = keyof typeof PEOPLE;
const people = {} as Record<Person, UserT>;
let id: string;
let backupId: string;

beforeAll(async () => {
  h.root = fs.mkdtempSync(path.join(tmpdir(), "dk-files-"));
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  ({ GameFilesError } = await import("../../../src/modules/game-servers/infrastructure/containers/game-files"));
  const { registerGameFileRoutes } = await import("../../../src/modules/game-servers/game-servers.module");
  app = Fastify();
  await registerGameFileRoutes(app);
  for (const [name, [role]] of Object.entries(PEOPLE)) {
    const [user] = await db
      .insert(users)
      .values({ email: `${name}@example.com`, password: "x", role })
      .returning();
    people[name as Person] = user!;
  }
}, 60_000);
afterAll(async () => {
  await app?.close();
  await close?.();
  fs.rmSync(h.root, { recursive: true, force: true });
});

beforeEach(async () => {
  await db.delete(projects);
  await db.delete(auditLogs);
  h.calls = [];
  h.fail = null;
  const [project] = await db.insert(projects).values({ name: "p" }).returning();
  for (const [name, [, role]] of Object.entries(PEOPLE)) {
    if (role) {
      await db
        .insert(projectMembers)
        .values({ projectId: project!.id, userId: people[name as Person].id, role });
    }
  }
  const [server] = await db
    .insert(gameServers)
    .values({
      projectId: project!.id,
      name: "mc",
      gameId: "g",
      gameName: "G",
      specVersion: "1",
      spec: { volumes: [] } as any,
      image: "i",
      memoryMb: 1024,
    })
    .returning();
  id = server!.id;
  fs.mkdirSync(path.join(h.root, id), { recursive: true });
  fs.writeFileSync(path.join(h.root, id, "a.tar.gz"), "ARCHIVE");
  const [backup] = await db
    .insert(gameServerBackups)
    .values({ gameServerId: id, filename: "a.tar.gz", status: "success", trigger: "manual" })
    .returning();
  backupId = backup!.id;
});

const bearer = (who: Person | null) =>
  who
    ? { authorization: `Bearer ${jwt.sign({ userId: people[who].id }, "secret")}` }
    : ({} as Record<string, string>);
const upload = (who: Person | null, headers = {}, server = id, payload = "hello") =>
  app.inject({
    method: "POST",
    url: `/api/game-servers/${server}/files/upload?volume=data&path=mods&name=a.jar`,
    headers: { "content-type": "application/octet-stream", ...bearer(who), ...headers },
    payload,
  });
const get = (who: Person | null, rest: string, server = id, headers = {}) =>
  app.inject({
    method: "GET",
    url: `/api/game-servers/${server}/${rest}`,
    headers: { ...bearer(who), ...headers },
  });
const DOWNLOAD = "files/download?volume=data&path=world";

describe("who may do what", () => {
  const statuses = async (request: (who: Person | null) => Promise<{ statusCode: number }>) =>
    Object.fromEntries(
      await Promise.all(
        [null, ...(Object.keys(PEOPLE) as Person[])].map(
          async (who) => [who ?? "nobody", (await request(who)).statusCode] as const,
        ),
      ),
    );

  it("an upload is code: it takes both roles", async () => {
    expect(await statuses((who) => upload(who))).toEqual({
      nobody: 401,
      outsider: 404,
      viewer: 403,
      viewerAsOperator: 403,
      operator: 200,
      admin: 200,
    });
    expect(h.calls).toHaveLength(2);
  });

  it("a download may hold secrets", async () => {
    const expected = {
      nobody: 401,
      outsider: 404,
      viewer: 403,
      viewerAsOperator: 200,
      operator: 200,
      admin: 200,
    };
    expect(await statuses((who) => get(who, DOWNLOAD))).toEqual(expected);
    expect(await statuses((who) => get(who, `backups/${backupId}/download`))).toEqual(expected);
  });

  it("no API token will do", async () => {
    const { generateApiToken } = await import("../../../src/modules/accounts/infrastructure/runtime/api-tokens");
    const { token, hash, prefix } = generateApiToken();
    await db.insert(apiTokens).values({
      userId: people.admin.id,
      name: "t",
      tokenHash: hash,
      tokenPrefix: prefix,
      scope: "write",
    });
    const headers = { authorization: `Bearer ${token}` };
    expect((await upload(null, headers)).statusCode).toBe(403);
    expect((await get(null, DOWNLOAD, id, headers)).statusCode).toBe(403);
    expect(h.calls).toEqual([]);
  });

  it("a server that is not there is like one that is not yours", async () => {
    for (const server of [MISSING, "nope"]) {
      for (const response of [
        await upload("admin", {}, server),
        await get("admin", DOWNLOAD, server),
        await get("admin", `backups/${backupId}/download`, server),
      ]) {
        expect([response.statusCode, response.json()]).toEqual([
          404,
          { error: "Game server not found" },
        ]);
      }
    }
  });
});

describe("an upload", () => {
  it("is streamed into the volume, and audited", async () => {
    const response = await upload("operator");
    expect([response.statusCode, response.json()]).toEqual([200, { success: true }]);
    expect(h.calls).toEqual([["upload", id, "data", "mods", "a.jar", 5, "hello"]]);
    const [entry] = await db.select().from(auditLogs);
    expect(entry).toMatchObject({
      action: "game_server.file_upload",
      userId: people.operator.id,
      resourceType: "game_server",
      resourceId: id,
      resourceName: "mc",
      metadata: { volume: "data", path: "mods/a.jar", size: 5 },
    });
  });

  it("has a limit and a type", async () => {
    expect((await upload("operator", {}, id, "x".repeat(1001))).statusCode).toBe(413);
    const json = await upload("operator", { "content-type": "application/json" }, id, "{}");
    expect(json.statusCode).toBe(415);
    expect(h.calls).toEqual([]);
  });

  it("tells what went wrong, but not of the inside", async () => {
    const failing = async (err: unknown) => {
      h.fail = err;
      const response = await upload("operator");
      return [response.statusCode, response.json().error];
    };
    expect(await failing(new GameFilesError("NOT_FOUND", "No such directory"))).toEqual([
      404,
      "No such directory",
    ]);
    expect(await failing(new GameFilesError("BAD_REQUEST", "Bad name"))).toEqual([400, "Bad name"]);
    expect(await failing(new GameFilesError("PAYLOAD_TOO_LARGE", "Big"))).toEqual([413, "Big"]);
    expect(await failing(new Error("Size mismatch"))).toEqual([400, "The upload was incomplete"]);
    expect(await failing(new Error("connect /var/run/docker.sock"))).toEqual([
      500,
      "File transfer failed",
    ]);
    expect(await db.select().from(auditLogs)).toEqual([]);
  });
});

describe("a download", () => {
  it("of a file or folder keeps its name", async () => {
    const response = await get("operator", DOWNLOAD);
    expect(response.body).toBe("DATA");
    expect(response.headers).toMatchObject({
      "content-type": "application/octet-stream",
      "content-length": "4",
      "content-disposition": `attachment; filename="w_rld _1_.tar"; filename*=UTF-8''w%C3%B6rld%20%221%22.tar`,
    });
    expect(h.calls).toEqual([["download", id, "data", "world"]]);
    h.fail = new GameFilesError("NOT_FOUND", "No such file");
    expect((await get("operator", DOWNLOAD)).statusCode).toBe(404);
  });

  it("of a backup sends its archive", async () => {
    const response = await get("operator", `backups/${backupId}/download`);
    expect(response.body).toBe("ARCHIVE");
    expect(response.headers["content-disposition"]).toContain('filename="mc-a.tar.gz"');
    expect(response.headers["content-length"]).toBe("7");
  });

  it("of a backup needs a good one, and its file", async () => {
    const error = async (backup: string) => {
      const response = await get("operator", `backups/${backup}/download`);
      return [response.statusCode, response.json().error];
    };
    expect(await error(MISSING)).toEqual([404, "Backup not found"]);
    expect(await error("nope")).toEqual([404, "Backup not found"]);
    fs.rmSync(path.join(h.root, id, "a.tar.gz"));
    expect(await error(backupId)).toEqual([404, "Backup file is missing"]);
    await db.update(gameServerBackups).set({ status: "failed" });
    expect(await error(backupId)).toEqual([404, "Backup not found"]);
  });
});
