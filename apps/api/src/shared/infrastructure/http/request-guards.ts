import { isRateLimited } from "@/shared/infrastructure/redis/redis";
import { clientIp } from "./client-ip";

import type { FastifyInstance, FastifyRequest } from "fastify";

/** The posture every route keeps, and every procedure but the one below. */
export const DEFAULT_BODY_LIMIT = 1_048_576;
/**
 * A configuration manifest carries the Compose file of every stack, so it does
 * not fit in 1 MiB. The tRPC adapter registers a single catch-all route and
 * takes no per-procedure body limit, so the route's limit is raised and
 * `isTooLarge` holds every other procedure to the old one.
 */
const TRPC_BODY_LIMIT = 4 * DEFAULT_BODY_LIMIT;
const LARGE_BODY_PROCEDURES = new Set(["config.import"]);

const MINUTE_MS = 60_000;

/**
 * tRPC batches several procedures into one POST, so a batch that includes the
 * import is allowed rather than rejected outright.
 */
const isTooLarge = (req: FastifyRequest): boolean => {
  const { path = "" } = req.params as { path?: string };
  const allowsLargeBody = path.split(",").some((name) => LARGE_BODY_PROCEDURES.has(name));
  return !allowsLargeBody && Number(req.headers["content-length"] ?? 0) > DEFAULT_BODY_LIMIT;
};

/** What every request goes through before its route. Add it before the tRPC plugin. */
export const addRequestGuards = (server: FastifyInstance): void => {
  server.addHook("onRequest", async (req, reply) => {
    const ip = clientIp(req);
    // The route it matched, not what was typed: `/%74rpc/x` is `/trpc/x` too.
    const route = req.routeOptions.url ?? req.url;
    const isTrpc = route.startsWith("/trpc/");

    if (isTrpc && req.method === "POST") {
      // A form of another site cannot send JSON without asking first (CSRF).
      if (!req.headers["content-type"]?.includes("application/json")) {
        return reply.status(415).send({ error: "Content-Type must be application/json" });
      }
      if (isTooLarge(req)) return reply.status(413).send({ error: "Payload too large" });
    }

    if (isTrpc || route.startsWith("/api/")) {
      if (await isRateLimited(`global:${ip}`, 200, MINUTE_MS)) {
        return reply.status(429).send({ error: "Too many requests. Please slow down." });
      }
    }

    // Attempts to log in have a stricter limit, in `modules/accounts`.
    // Webhooks: a GitHub App delivers every repository of every installation
    // through this one endpoint from a small IP range, and GitHub never retries
    // a delivery it failed to hand over — a dropped request is a lost deploy,
    // so the bucket has to be generous.
    if (route.startsWith("/api/webhooks")) {
      if (await isRateLimited(`webhook:${ip}`, 120, MINUTE_MS)) {
        return reply.status(429).send({ error: "Too many webhook requests." });
      }
    }
  });

  // The tRPC plugin registers `/trpc/:path` with no route options of its own,
  // and an onRoute hook added before it is registered still fires for it.
  server.addHook("onRoute", (route) => {
    if (route.url === "/trpc/:path") route.bodyLimit = TRPC_BODY_LIMIT;
  });
};
