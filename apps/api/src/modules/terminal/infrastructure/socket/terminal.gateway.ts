import type { Socket } from "socket.io";
import type { TerminalClient } from "@/modules/terminal/application/terminal-client";
import type { TerminalSessions } from "@/modules/terminal/application/terminal-sessions";
import type { Size } from "@/modules/terminal/domain/container-shell";

/**
 * What a client sends can be anything, and nobody catches what a listener of
 * Socket.IO throws: it would stop the API.
 */
const fieldsOf = (data: unknown): Record<string, unknown> =>
  typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const count = (value: unknown, otherwise: number): number =>
  Number.isInteger(value) && Number(value) > 0 ? Number(value) : otherwise;
const sizeOf = ({ cols, rows }: Record<string, unknown>): Size => ({
  columns: count(cols, 80),
  rows: count(rows, 24),
});

const clientOf = (socket: Socket): TerminalClient => ({
  id: socket.id,
  isGone: () => socket.disconnected,
  ready: (sessionId, shell) => void socket.emit("terminal:ready", { sessionId, shell }),
  output: (sessionId, data) => void socket.emit("terminal:output", { sessionId, data }),
  ended: (sessionId, reason) => void socket.emit("terminal:ended", { sessionId, reason }),
  failed: (sessionId, error) => void socket.emit("terminal:error", { sessionId, error }),
});

export const createTerminalGateway =
  (sessions: TerminalSessions) =>
  (socket: Socket): void => {
    const client = clientOf(socket);

    socket.on("terminal:start", (data: unknown) => {
      const fields = fieldsOf(data);
      const [token, container] = [text(fields.token), text(fields.containerId)];
      return sessions.open(client, { token, container, size: sizeOf(fields) });
    });
    socket.on("terminal:input", (data: unknown) => {
      const fields = fieldsOf(data);
      sessions.write(client, text(fields.sessionId), text(fields.data));
    });
    socket.on("terminal:resize", (data: unknown) => {
      const fields = fieldsOf(data);
      return sessions.resize(client, text(fields.sessionId), sizeOf(fields));
    });
    socket.on("terminal:stop", (data: unknown) => {
      sessions.stop(client, text(fieldsOf(data).sessionId));
    });
    socket.on("disconnect", () => sessions.forget(client));
  };
