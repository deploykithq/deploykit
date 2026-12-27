import { createContext } from "@/trpc";
import { DomainError } from "@/shared/domain/errors";

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Readable } from "stream";
import type { Actor } from "@/shared/application/actor";
import type { TransferFilesHandler } from "@/modules/game-servers/application/commands/transfer-files.handler";
import type { FileDownload } from "@/modules/game-servers/domain/file-transfers";

const MIB = 1024 * 1024;

const uploadLimit = (): number => {
  const configured = Number(process.env.GAME_UPLOAD_MAX_BYTES);
  return Number.isFinite(configured) && configured > 0 ? configured : 256 * MIB;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const STATUS: Partial<Record<DomainError["code"], number>> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
};

/** The same login as tRPC's, but only with a session. */
const actorOf = async (req: FastifyRequest): Promise<Actor> => {
  const { user, ip, apiToken } = await createContext(req);
  if (!user) throw new HttpError(401, "Unauthorized");
  // An upload is code, and no `read` scope would be checked here.
  if (apiToken) throw new HttpError(403, "Not available to API tokens");
  return { user, ip, apiToken };
};

const serverIdOf = (id: string): string => {
  if (!UUID.test(id)) throw new HttpError(404, "Game server not found");
  return id;
};

const fail = (reply: FastifyReply, err: unknown) => {
  const { message } = err as Error;
  if (err instanceof HttpError) return reply.status(err.status).send({ error: message });
  if (err instanceof DomainError) {
    return reply.status(STATUS[err.code] ?? 400).send({ error: message });
  }
  if (/size mismatch|premature/i.test(message)) {
    return reply.status(400).send({ error: "The upload was incomplete" });
  }
  reply.log.error(err);
  return reply.status(500).send({ error: "File transfer failed" });
};

const send = (reply: FastifyReply, { stream, fileName, size }: FileDownload<Readable>) => {
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, "_");
  reply.header(
    "Content-Disposition",
    `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
  );
  reply.header("Content-Type", "application/octet-stream");
  if (size !== undefined) reply.header("Content-Length", String(size));
  return reply.send(stream);
};

const text = (value: unknown): string => (typeof value === "string" ? value : "");

interface FileRouteI {
  Params: { id: string };
  Querystring: Record<string, string>;
}

/**
 * Uploads and downloads, which tRPC cannot carry: it takes JSON of up to 1 MiB.
 * Bodies are streamed straight into the volume.
 */
export const createGameFileRoutes =
  (transfers: TransferFilesHandler<Readable>) =>
  async (server: FastifyInstance): Promise<void> => {
    const limit = uploadLimit();

    await server.register(async (app) => {
      app.addContentTypeParser("application/octet-stream", (_req, payload, done) =>
        done(null, payload),
      );

      app.post<FileRouteI>(
        "/api/game-servers/:id/files/upload",
        { bodyLimit: limit },
        async (req, reply) => {
          try {
            const actor = await actorOf(req);
            const serverId = serverIdOf(req.params.id);
            const { volume, path, name } = req.query;
            const size = Number(req.headers["content-length"]);
            if (!Number.isInteger(size) || size < 0) {
              throw new HttpError(411, "Content-Length is required");
            }
            if (size > limit) {
              throw new HttpError(413, `Uploads are limited to ${Math.round(limit / MIB)} MB`);
            }
            if (!req.headers["content-type"]?.startsWith("application/octet-stream")) {
              throw new HttpError(415, "Content-Type must be application/octet-stream");
            }
            const file = { volume: text(volume), directory: text(path), name: text(name), size };
            await transfers.upload(actor, serverId, file, req.body as Readable);
            return reply.send({ success: true });
          } catch (err) {
            return fail(reply, err);
          }
        },
      );

      app.get<FileRouteI>("/api/game-servers/:id/files/download", async (req, reply) => {
        try {
          const { volume, path } = req.query;
          const actor = await actorOf(req);
          const serverId = serverIdOf(req.params.id);
          return send(reply, await transfers.download(actor, serverId, text(volume), text(path)));
        } catch (err) {
          return fail(reply, err);
        }
      });

      app.get<{ Params: { id: string; backupId: string } }>(
        "/api/game-servers/:id/backups/:backupId/download",
        async (req, reply) => {
          try {
            const actor = await actorOf(req);
            const serverId = serverIdOf(req.params.id);
            const backupId = UUID.test(req.params.backupId) ? req.params.backupId : null;
            return send(reply, await transfers.downloadBackup(actor, serverId, backupId));
          } catch (err) {
            return fail(reply, err);
          }
        },
      );
    });
  };
