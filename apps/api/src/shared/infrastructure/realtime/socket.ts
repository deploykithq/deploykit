import { Server as SocketServer } from "socket.io";

import type { Server as HttpServer } from "http";
import type { Socket } from "socket.io";

interface LiveUser {
  id: string;
  role: string;
}

/** Who may see what. The modules answer; this file knows none of them. */
interface LiveAccess {
  /** Whose session a token is, or null. */
  userOf: (token: unknown) => Promise<LiveUser | null>;
  canViewDeployment: (user: LiveUser, deploymentId: string) => Promise<boolean>;
  canViewService: (user: LiveUser, ref: string) => Promise<boolean>;
  canViewTaskRun: (user: LiveUser, runId: string) => Promise<boolean>;
}

interface LogViewers {
  /** After somebody who may see them joins the logs of a container. */
  onLogsSubscribed?: (containerId: string) => Promise<void> | void;
  /** After somebody leaves them; `roomEmpty` if nobody is left. */
  onLogsUnsubscribed?: (containerId: string, roomEmpty: boolean) => void;
}

interface SocketOptions {
  access: LiveAccess;
  logViewers?: LogViewers;
  /** Given every socket that connects, for the events of a module. */
  gateways?: ((socket: Socket) => void)[];
}

let live: { io: SocketServer; access: LiveAccess } | null = null;

/**
 * Listens to an event that carries a reference. What a client sends can be
 * anything, and nobody catches what a listener throws or rejects with: it
 * would stop the whole API.
 */
const listen = (
  socket: Socket,
  event: string,
  run: (ref: string) => Promise<void> | void,
): void => {
  socket.on(event, async (ref: unknown) => {
    if (typeof ref !== "string") return;
    try {
      await run(ref);
    } catch (err) {
      console.error(`[socket] ${event} failed:`, err instanceof Error ? err.message : err);
    }
  });
};

/** `subscribe:<room>` and `unsubscribe:<room>`, for the room `<room>:<ref>`. */
const joinRooms = (
  socket: Socket,
  io: SocketServer,
  access: LiveAccess,
  { onLogsSubscribed, onLogsUnsubscribed }: LogViewers,
): void => {
  const mayJoin = {
    deployment: access.canViewDeployment,
    logs: access.canViewService,
    metrics: access.canViewService,
    "task-run": access.canViewTaskRun,
  };
  for (const [room, canView] of Object.entries(mayJoin)) {
    listen(socket, `subscribe:${room}`, async (ref) => {
      if (!(await canView(socket.data.user, ref))) return;
      await socket.join(`${room}:${ref}`);
      if (room === "logs") await onLogsSubscribed?.(ref);
    });
    listen(socket, `unsubscribe:${room}`, async (ref) => {
      await socket.leave(`${room}:${ref}`);
      if (room === "logs") {
        onLogsUnsubscribed?.(ref, !io.sockets.adapter.rooms.get(`logs:${ref}`)?.size);
      }
    });
  }
};

const initSocket = (
  httpServer: HttpServer,
  { access, logViewers = {}, gateways = [] }: SocketOptions,
): SocketServer => {
  if (!process.env.WEB_URL && process.env.NODE_ENV === "production") {
    console.warn(
      "[socket] WEB_URL is not set — Socket.IO CORS will default to http://localhost:5173",
    );
  }

  const io = new SocketServer(httpServer, {
    cors: {
      origin: process.env.WEB_URL || "http://localhost:5173",
      credentials: true,
    },
    path: "/ws",
  });
  live = { io, access };

  // Every connection must present a valid JWT in the handshake.
  io.use(async (socket, next) => {
    const user = await access.userOf(socket.handshake.auth?.token).catch(() => null);
    if (!user) {
      next(new Error("Unauthorized"));
      return;
    }
    socket.data.user = user;
    next();
  });

  io.on("connection", (socket) => {
    console.log(`[socket] Client connected: ${socket.id} (user ${socket.data.user.id})`);
    joinRooms(socket, io, access, logViewers);
    socket.on("disconnect", () => {
      console.log(`[socket] Client disconnected: ${socket.id}`);
    });
    for (const register of gateways) register(socket);
  });

  return io;
};

const getIO = (): SocketServer => {
  if (!live) throw new Error("Socket.IO not initialized");
  return live.io;
};

const emitDeployLog = (deploymentId: string, log: string) => {
  live?.io.to(`deployment:${deploymentId}`).emit("deploy:log", {
    deploymentId,
    log,
  });
};

const emitDeployStatus = (deploymentId: string, status: string, data?: Record<string, any>) => {
  live?.io.to(`deployment:${deploymentId}`).emit("deploy:status", {
    deploymentId,
    status,
    ...data,
  });
  // Broadcast a minimal payload (ids + status only) so dashboards can
  // refresh without leaking deployment details to unrelated users.
  live?.io.emit("service:updated", { deploymentId, status });
};

const emitContainerLog = (containerId: string, log: string) => {
  live?.io.to(`logs:${containerId}`).emit("container:log", { containerId, log });
};

/**
 * To those connected who may see the service, for events that tell something
 * about it. Never fails.
 */
const emitToViewers = async (serviceId: string, event: string, payload: object): Promise<void> => {
  if (!live) return;
  const { io, access } = live;
  for (const socket of io.sockets.sockets.values()) {
    const allowed = await access.canViewService(socket.data.user, serviceId).catch(() => false);
    if (allowed) socket.emit(event, payload);
  }
};

const emitServiceStatus = (serviceId: string, status: string) => {
  live?.io.emit("service:updated", { serviceId, status });
};

const emitTaskLog = (runId: string, log: string) => {
  live?.io.to(`task-run:${runId}`).emit("task:log", { runId, log });
};

const emitTaskStatus = (runId: string, status: string, exitCode?: number | null) => {
  live?.io.to(`task-run:${runId}`).emit("task:status", {
    runId,
    status,
    exitCode: exitCode ?? null,
  });
};

export {
  initSocket,
  getIO,
  emitDeployLog,
  emitDeployStatus,
  emitContainerLog,
  emitServiceStatus,
  emitToViewers,
  emitTaskLog,
  emitTaskStatus,
  type LiveAccess,
};
