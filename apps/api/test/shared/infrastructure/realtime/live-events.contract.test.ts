import { createServer } from "node:http";

import jwt from "jsonwebtoken";
import { io } from "socket.io-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import * as schema from "../../../../src/db/schema/index";
import { createTestDb } from "../../../support/test-db";

import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Socket } from "socket.io-client";
import type { DB } from "../../../../src/db/index";

/**
 * Who hears what over Socket.IO, with a real server, real clients and a real
 * database. Written against `lib/socket.ts` as it was before it was split,
 * which a message could stop, and with it the whole API.
 */

const h = vi.hoisted(() => ({
  db: undefined as unknown as DB,
  broken: false,
  hooks: [] as unknown[][],
  crashes: [] as unknown[],
}));

vi.mock("../../../../src/db/index", () => ({
  get db() {
    if (h.broken) throw new Error("the database is away");
    return h.db;
  },
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const USERS = { admin: id(1), operator: id(2), viewer: id(3), stranger: id(4) };
type Who = keyof typeof USERS;
const [PROJECT, APP, STACK, DATABASE, GAME] = [10, 11, 12, 13, 14].map(id) as string[];
const [APP_DEPLOY, STACK_DEPLOY, APP_RUN, STACK_RUN, DB_RUN] = [20, 21, 22, 23, 24].map(id) as [
  string,
  string,
  string,
  string,
  string,
];

let live: typeof import("../../../../src/shared/infrastructure/realtime/socket");
let server: Server;
let close: () => Promise<void>;
let port: number;
const clients: Socket[] = [];
const crashed = (err: unknown) => void h.crashes.push(err);
let listeners: NodeJS.UnhandledRejectionListener[] = [];

const token = (userId: string, secret = process.env.JWT_SECRET!) => jwt.sign({ userId }, secret);

const connect = (credential?: unknown): Promise<Socket> =>
  new Promise((resolve, reject) => {
    const socket = io(`http://127.0.0.1:${port}`, {
      path: "/ws",
      auth: { token: credential },
      reconnection: false,
      forceNew: true,
      transports: ["websocket"],
    });
    clients.push(socket);
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", reject);
  });
const as = (who: Who) => connect(token(USERS[who]));

/** Everything a client hears from now on. */
const ear = (socket: Socket) => {
  const heard: unknown[][] = [];
  socket.onAny((...args) => heard.push(args));
  return heard;
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 120));

beforeAll(async () => {
  process.env.JWT_SECRET = "a-secret-for-the-tests-of-live-events";
  const { db, close: closeDb } = await createTestDb();
  h.db = db;
  close = closeDb;
  await db.insert(schema.users).values(
    Object.entries(USERS).map(([who, userId]) => ({
      id: userId,
      email: `${who}@example.com`,
      password: "x",
      // The role on the instance is not the one that counts here.
      role: who === "admin" ? "admin" : who === "stranger" ? "operator" : "viewer",
    })),
  );
  await db.insert(schema.projects).values({ id: PROJECT, name: "p" });
  await db.insert(schema.projectMembers).values([
    { projectId: PROJECT!, userId: USERS.operator, role: "operator" },
    { projectId: PROJECT!, userId: USERS.viewer, role: "viewer" },
  ]);
  await db.insert(schema.applications).values({
    id: APP,
    projectId: PROJECT!,
    name: "app",
    containerId: "app-container",
  } as typeof schema.applications.$inferInsert);
  await db.insert(schema.composeServices).values({
    id: STACK,
    projectId: PROJECT!,
    name: "stack",
    sourceType: "raw",
    composeFile: "services: {}",
  } as typeof schema.composeServices.$inferInsert);
  await db.insert(schema.databases).values({
    id: DATABASE,
    projectId: PROJECT!,
    name: "db",
    type: "postgresql",
    internalPort: 5432,
    containerId: "db-container",
  } as typeof schema.databases.$inferInsert);
  await db.insert(schema.gameServers).values({
    id: GAME,
    projectId: PROJECT!,
    name: "game",
    containerId: "game-container",
    gameId: "x",
    gameName: "x",
    specVersion: "1",
    spec: {},
    image: "x",
    memoryMb: 512,
  } as unknown as typeof schema.gameServers.$inferInsert);
  await db.insert(schema.deployments).values([
    { id: APP_DEPLOY, applicationId: APP, status: "queued" },
    { id: STACK_DEPLOY, composeServiceId: STACK, status: "queued" },
  ]);
  const run = { command: "true", status: "running", timeoutSeconds: 60, trigger: "manual" };
  await db.insert(schema.taskRuns).values([
    { ...run, id: APP_RUN, applicationId: APP },
    { ...run, id: STACK_RUN, composeServiceId: STACK, serviceName: "web" },
    { ...run, id: DB_RUN, databaseId: DATABASE },
  ] as (typeof schema.taskRuns.$inferInsert)[]);

  live = await import("../../../../src/shared/infrastructure/realtime/socket");
  server = createServer();
  const { userOfAccessToken } = await import("../../../../src/modules/accounts/accounts.api");
  const { canViewDeployment, canViewService, canViewTaskRun } =
    await import("../../../../src/modules/projects/projects.api");
  live.initSocket(server, {
    access: { userOf: userOfAccessToken, canViewDeployment, canViewService, canViewTaskRun },
    logViewers: {
      onLogsSubscribed: (ref) => {
        h.hooks.push(["subscribed", ref]);
        if (ref === "game-container") throw new Error("no such container");
      },
      onLogsUnsubscribed: (ref, empty) => void h.hooks.push(["unsubscribed", ref, empty]),
    },
    gateways: [(socket) => socket.on("ping:module", (reply) => reply("pong"))],
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
}, 60_000);

afterAll(async () => {
  live.getIO().close();
  await close();
});

beforeEach(() => {
  Object.assign(h, { broken: false, hooks: [], crashes: [] });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  // What nobody catches ends the process, so it must be seen here instead.
  listeners = process.listeners("unhandledRejection");
  process.removeAllListeners("unhandledRejection").on("unhandledRejection", crashed);
});
afterEach(async () => {
  for (const socket of clients.splice(0)) socket.close();
  await settle();
  process.removeListener("unhandledRejection", crashed);
  for (const listener of listeners) process.on("unhandledRejection", listener);
  vi.restoreAllMocks();
});

describe("connecting", () => {
  it("lets nobody in while the database is away, and goes on", async () => {
    h.broken = true;
    await expect(as("viewer")).rejects.toThrow("Unauthorized");
    expect(h.crashes).toEqual([]);
  });

  it("lets in who has a session, and nobody else", async () => {
    expect((await as("viewer")).connected).toBe(true);
    for (const bad of [
      undefined,
      "nope",
      { toString: 1 },
      token(USERS.admin, "another-secret"),
      token(id(99)),
      "dk_an-api-token",
    ]) {
      await expect(connect(bad)).rejects.toThrow("Unauthorized");
    }
  });

  it("hands every socket to the modules that listen", async () => {
    const socket = await as("viewer");
    expect(await socket.emitWithAck("ping:module")).toBe("pong");
  });
});

/** Joins as each of them and tells who heard it. */
const whoHears = async (event: string, ref: unknown, say: () => void): Promise<Who[]> => {
  const everyone = Object.keys(USERS) as Who[];
  const ears = await Promise.all(
    everyone.map(async (who) => {
      const socket = await as(who);
      socket.emit(event, ref);
      return ear(socket);
    }),
  );
  await settle();
  say();
  await settle();
  return everyone.filter((_, i) => ears[i]!.some(([name]) => name !== "service:updated"));
};

const MEMBERS = ["admin", "operator", "viewer"];

describe("rooms", () => {
  it.each([
    ["an application", APP_DEPLOY],
    ["a stack", STACK_DEPLOY],
  ])("shows the deployment of %s to the members of its project", async (_, ref) => {
    const say = () => live.emitDeployLog(ref, "text");
    expect(await whoHears("subscribe:deployment", ref, say)).toEqual(MEMBERS);
  });

  it.each([
    ["an application", APP],
    ["its container", "app-container"],
    ["a stack", STACK],
    ["a database", DATABASE],
    ["the container of a database", "db-container"],
    ["a game server", GAME],
  ])("shows the logs of %s to the members of its project", async (_, ref) => {
    const say = () => live.emitContainerLog(ref!, "text");
    expect(await whoHears("subscribe:logs", ref, say)).toEqual(MEMBERS);
  });

  it("shows metrics to the members of the project", async () => {
    const say = () => void live.getIO().to(`metrics:${APP}`).emit("metrics:update", {});
    expect(await whoHears("subscribe:metrics", APP, say)).toEqual(MEMBERS);
  });

  it.each([
    ["an application", APP_RUN],
    ["a stack", STACK_RUN],
    ["a database", DB_RUN],
  ])("shows what a task of %s prints only to who may see secrets", async (_, ref) => {
    const say = () => live.emitTaskLog(ref, "text");
    expect(await whoHears("subscribe:task-run", ref, say)).toEqual(["admin", "operator"]);
  });

  it("shows nothing of what does not exist, not even to an admin", async () => {
    const say = () => {
      live.emitDeployLog(id(99), "text");
      live.emitTaskLog(id(99), "text");
      live.emitContainerLog("unknown", "text");
    };
    for (const event of ["subscribe:deployment", "subscribe:task-run"]) {
      expect(await whoHears(event, id(99), say)).toEqual([]);
    }
    expect(await whoHears("subscribe:logs", "unknown", say)).toEqual([]);
  });

  it("stops telling who leaves, and says when nobody is left", async () => {
    const [one, two] = [await as("admin"), await as("viewer")];
    const heard = ear(one);
    for (const socket of [one, two]) socket.emit("subscribe:logs", APP);
    one.emit("subscribe:deployment", APP_DEPLOY);
    one.emit("subscribe:metrics", APP);
    one.emit("subscribe:task-run", APP_RUN);
    await settle();
    one.emit("unsubscribe:logs", APP);
    one.emit("unsubscribe:deployment", APP_DEPLOY);
    one.emit("unsubscribe:metrics", APP);
    one.emit("unsubscribe:task-run", APP_RUN);
    await settle();
    two.emit("unsubscribe:logs", APP);
    await settle();
    live.emitContainerLog(APP!, "text");
    live.emitDeployLog(APP_DEPLOY, "text");
    live.getIO().to(`metrics:${APP}`).emit("metrics:update", {});
    live.emitTaskLog(APP_RUN, "text");
    await settle();
    expect(heard).toEqual([]);
    expect(h.hooks).toEqual([
      ["subscribed", APP],
      ["subscribed", APP],
      ["unsubscribed", APP, false],
      ["unsubscribed", APP, true],
    ]);
  });

  it("joins the room although the log cannot be followed", async () => {
    const say = () => live.emitContainerLog("game-container", "text");
    expect(await whoHears("subscribe:logs", "game-container", say)).toEqual(MEMBERS);
  });
});

describe("what is told", () => {
  it("has the shape the web expects", async () => {
    const socket = await as("admin");
    socket.emit("subscribe:deployment", APP_DEPLOY);
    socket.emit("subscribe:logs", APP);
    socket.emit("subscribe:task-run", APP_RUN);
    await settle();
    const heard = ear(socket);
    live.emitDeployLog(APP_DEPLOY, "a");
    live.emitDeployStatus(APP_DEPLOY, "running", { extra: 1 });
    live.emitContainerLog(APP!, "b");
    live.emitServiceStatus(APP!, "stopped");
    live.emitTaskLog(APP_RUN, "c");
    live.emitTaskStatus(APP_RUN, "failed", 3);
    live.emitTaskStatus(APP_RUN, "timed_out");
    await settle();
    expect(heard).toEqual([
      ["deploy:log", { deploymentId: APP_DEPLOY, log: "a" }],
      ["deploy:status", { deploymentId: APP_DEPLOY, status: "running", extra: 1 }],
      ["service:updated", { deploymentId: APP_DEPLOY, status: "running" }],
      ["container:log", { containerId: APP, log: "b" }],
      ["service:updated", { serviceId: APP, status: "stopped" }],
      ["task:log", { runId: APP_RUN, log: "c" }],
      ["task:status", { runId: APP_RUN, status: "failed", exitCode: 3 }],
      ["task:status", { runId: APP_RUN, status: "timed_out", exitCode: null }],
    ]);
  });

  it("tells about a service only to who may see it", async () => {
    const [viewer, stranger] = [await as("viewer"), await as("stranger")];
    const [heard, nothing] = [ear(viewer), ear(stranger)];
    await live.emitToViewers(APP!, "alert:fired", { serviceId: APP });
    await settle();
    expect(heard).toEqual([["alert:fired", { serviceId: APP }]]);
    expect(nothing).toEqual([]);
  });
});

/** Nobody catches what a listener throws: it would stop the whole API. */
describe("whatever a client sends", () => {
  const EVENTS = ["deployment", "logs", "metrics", "task-run"].flatMap((room) => [
    `subscribe:${room}`,
    `unsubscribe:${room}`,
  ]);
  const ODD: unknown[] = [
    undefined,
    null,
    7,
    "",
    "not-a-uuid",
    "x".repeat(500),
    {},
    [],
    { toString: 1 },
  ];

  it.each(EVENTS)("never lets %s stop the API", async (event) => {
    const errors: unknown[] = [];
    const seen = (err: unknown) => void errors.push(err);
    const before = process.listeners("uncaughtException");
    process.removeAllListeners("uncaughtException").on("uncaughtException", seen);
    try {
      const socket = await as("viewer");
      for (const value of ODD) socket.emit(event, value);
      socket.emit(event);
      await settle();
    } finally {
      process.removeAllListeners("uncaughtException");
      for (const listener of before) process.on("uncaughtException", listener);
    }
    expect([...errors, ...h.crashes].map(String)).toEqual([]);
  });

  it("nor a database that is away", async () => {
    const socket = await as("viewer");
    h.broken = true;
    for (const event of EVENTS) socket.emit(event, APP);
    await settle();
    expect(h.crashes.map(String)).toEqual([]);
  });
});
