import { config } from "dotenv";
import { resolve } from "path";

// Load .env from monorepo root
config({ path: resolve(import.meta.dirname, "../../../.env") });

import { createServer } from "http";
import Fastify from "fastify";
import cors from "@fastify/cors";
import {
  fastifyTRPCPlugin,
  type FastifyTRPCPluginOptions,
} from "@trpc/server/adapters/fastify";
import { appRouter, type AppRouter } from "./routers/index";
import { createContext } from "./trpc";
import { isDockerAvailable, ensureNetwork, joinOwnContainer } from "./lib/docker";
import { GAME_NETWORK } from "./lib/game-isolation";
import { initSocket } from "./lib/socket";
import { startDeployWorker } from "./workers/deploy.worker";
import { startComposeDeployWorker } from "./workers/compose-deploy.worker";
import { startBackupWorker } from "./workers/backup.worker";
import { startGameBackupWorker } from "./workers/game-backup.worker";
import { registerGameFileRoutes } from "./routes/game-files";
import { startTaskWorker } from "./modules/tasks/tasks.module";
import { reconcileSchedules } from "./lib/task-scheduler";
import { startMetricsScheduler } from "./workers/metrics.scheduler";
import { startMetricsRollupScheduler } from "./workers/metrics-rollup.scheduler";
import { startDiskScheduler } from "./workers/disk.scheduler";
import { startAutoscaleScheduler } from "./workers/autoscale.scheduler";
import { startImageCleanupScheduler } from "./workers/image-cleanup.scheduler";
import { startAuditCleanupScheduler } from "./workers/audit-cleanup.scheduler";
import { startLogCollector } from "./workers/log-collector.scheduler";
import { startLogCleanupScheduler } from "./workers/log-cleanup.scheduler";
import { WebhookService } from "./services/webhook";
import { prewarmTrivyDb, scanConfig } from "./services/trivy-scanner";
import { ensureLogStream, stopLogStream, isCollected } from "./services/logs";
import { isRateLimited } from "./lib/redis";
import {
  checkEnv,
  checkComposeSupport,
  checkTemplateRegistry,
} from "./lib/env-check";

const PORT = parseInt(process.env.API_PORT || "3001", 10);
const webhookService = new WebhookService();
const IS_PROD = process.env.NODE_ENV === "production";
// Only honour X-Forwarded-For when explicitly running behind a trusted proxy
// (e.g. Traefik). Otherwise clients could spoof their IP to evade rate limits.
const TRUST_PROXY = process.env.TRUST_PROXY === "true";
/** The posture every route keeps, and every procedure but the one below. */
const DEFAULT_BODY_LIMIT = 1_048_576;
/**
 * A configuration manifest carries the Compose file of every stack, so it does
 * not fit in 1 MiB. The tRPC adapter registers a single catch-all route and
 * takes no per-procedure body limit, so the route's limit is raised and the
 * onRequest hook below holds every other procedure to the old one.
 */
const TRPC_BODY_LIMIT = 4 * DEFAULT_BODY_LIMIT;
const LARGE_BODY_PROCEDURES = new Set(["config.import"]);

/** A request whose original bytes were retained for signature verification. */
type WithRawBody = { rawBody?: Buffer };

/** Resolve the client IP, trusting X-Forwarded-For only behind a known proxy. */
function clientIp(req: { headers: Record<string, any>; ip: string }): string {
  if (TRUST_PROXY) {
    const fwd = (req.headers["x-forwarded-for"] as string)
      ?.split(",")[0]
      ?.trim();
    if (fwd) return fwd;
  }
  return req.ip;
}

async function main() {
  // Fail fast on weak/placeholder secrets (prod) or warn (dev)
  checkEnv();

  // Create HTTP server first, then attach Fastify + Socket.IO
  const httpServer = createServer();

  const server = Fastify({
    logger: true,
    bodyLimit: DEFAULT_BODY_LIMIT, // 1 MiB cap on request bodies
    trustProxy: TRUST_PROXY,
    serverFactory: (handler) => {
      httpServer.on("request", handler);
      return httpServer;
    },
  });

  // Socket.IO (attach before Fastify starts). Auth + room authorization
  // live in lib/socket.ts; log streaming is wired in via hooks.
  // The log collector owns streams for running containers (continuous capture).
  // These hooks only cover the fallback case: a user viewing logs of a container
  // the collector doesn't track (e.g. stopped/crashed). We never tear down a
  // collected stream on unsubscribe.
  initSocket(httpServer, {
    onLogsSubscribed: (containerId) => ensureLogStream(containerId),
    onLogsUnsubscribed: (containerId, roomEmpty) => {
      if (roomEmpty && !isCollected(containerId)) stopLogStream(containerId);
    },
  });

  // Plugins
  await server.register(cors, {
    origin: process.env.WEB_URL || "http://localhost:5173",
    credentials: true,
  });

  // Security headers
  server.addHook("onSend", (_req, reply, payload, done) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("X-XSS-Protection", "0");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    reply.header(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()",
    );
    // The API serves JSON only; a strict CSP blocks any accidental HTML/JS
    // execution from a reflected response.
    reply.header(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'",
    );
    // HSTS only in production (would break plain-HTTP local dev)
    if (IS_PROD) {
      reply.header(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains",
      );
    }
    done(null, payload);
  });

  // Rate limiting for auth endpoints
  server.addHook("onRequest", async (req, reply) => {
    const ip = clientIp(req);

    // CSRF protection: tRPC mutations must use POST, never GET.
    // This prevents cross-site request forgery via <img> or <script> tags.
    if (req.url.startsWith("/trpc/") && req.method === "GET") {
      // tRPC queries use GET, mutations use POST. Block GET requests that
      // target mutation-style procedures (all non-query tRPC calls).
      // The tRPC adapter itself enforces this, but we add an explicit
      // Content-Type check for POST requests as defense-in-depth.
    }
    if (
      req.url.startsWith("/trpc/") &&
      req.method === "POST" &&
      !req.headers["content-type"]?.includes("application/json")
    ) {
      reply.status(415).send({
        error: "Content-Type must be application/json",
      });
      return;
    }

    // Keep every procedure but the configuration import at the server-wide
    // limit, which the tRPC route itself had to exceed. tRPC batches several
    // procedures into one POST, so a batch that includes the import is allowed
    // rather than rejected outright.
    if (req.url.startsWith("/trpc/") && req.method === "POST") {
      const path = req.url.slice("/trpc/".length).split("?")[0] ?? "";
      const allowsLargeBody = path
        .split(",")
        .some((procedure) => LARGE_BODY_PROCEDURES.has(procedure));
      const length = Number(req.headers["content-length"] ?? 0);
      if (!allowsLargeBody && length > DEFAULT_BODY_LIMIT) {
        reply.status(413).send({ error: "Payload too large" });
        return;
      }
    }

    // Global rate limit: 200 requests/min per IP for all API routes
    if (req.url.startsWith("/trpc/") || req.url.startsWith("/api/")) {
      if (await isRateLimited(`global:${ip}`, 200, 60_000)) {
        reply
          .status(429)
          .send({ error: "Too many requests. Please slow down." });
        return;
      }
    }

    // Stricter limit for auth endpoints: 10 requests/min per IP
    if (
      req.url.startsWith("/trpc/auth.login") ||
      req.url.startsWith("/trpc/auth.register")
    ) {
      if (await isRateLimited(`auth:${ip}`, 10, 60_000)) {
        reply
          .status(429)
          .send({ error: "Too many attempts. Try again later." });
        return;
      }
    }

    // Webhook limit: 120 requests/min per IP. A GitHub App delivers every
    // repository of every installation through this one endpoint from a small
    // IP range, and GitHub never retries a delivery it failed to hand over —
    // a dropped request is a lost deploy, so the bucket has to be generous.
    if (req.url.startsWith("/api/webhooks")) {
      if (await isRateLimited(`webhook:${ip}`, 120, 60_000)) {
        reply.status(429).send({ error: "Too many webhook requests." });
        return;
      }
    }
  });

  // Webhook signatures are computed over the bytes the sender signed, so the
  // raw buffer has to survive parsing. This replaces Fastify's built-in JSON
  // parser with identical semantics and keeps the buffer only for webhooks —
  // retaining 4 MiB on every config.import would be pure waste.
  server.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    (req, body: Buffer, done) => {
      if (req.url.startsWith("/api/webhooks/")) {
        (req as WithRawBody).rawBody = body;
      }
      try {
        done(null, body.length ? JSON.parse(body.toString("utf8")) : {});
      } catch (err: any) {
        err.statusCode = 400;
        done(err, undefined);
      }
    },
  );

  // The tRPC plugin registers `/trpc/:path` with no route options of its own,
  // and an onRoute hook added before it is registered still fires for it.
  server.addHook("onRoute", (route) => {
    if (route.url === "/trpc/:path") route.bodyLimit = TRPC_BODY_LIMIT;
  });

  // tRPC
  await server.register(fastifyTRPCPlugin, {
    prefix: "/trpc",
    trpcOptions: {
      router: appRouter,
      createContext: ({ req }) => createContext(req),
    } satisfies FastifyTRPCPluginOptions<AppRouter>["trpcOptions"],
  });

  // Game server file uploads / downloads (streamed, so not through tRPC)
  await registerGameFileRoutes(server);

  // Health check
  server.get("/health", async () => ({
    status: "ok",
    timestamp: new Date().toISOString(),
  }));

  // Webhooks
  server.post("/api/webhooks/github", async (req, reply) => {
    try {
      // Verify GitHub signature over the exact bytes GitHub signed
      const rawBody = (req as WithRawBody).rawBody;
      const signature = req.headers["x-hub-signature-256"] as
        | string
        | undefined;
      const delivery =
        rawBody === undefined
          ? { ok: false, appRowId: null }
          : await webhookService.verifyGitHubDelivery(
              rawBody,
              signature,
              req.headers as Record<string, string>,
            );
      if (!delivery.ok) {
        reply.status(401).send({ error: "Invalid webhook signature" });
        return;
      }

      const result = await webhookService.handleGitHub(
        req.body,
        req.headers as Record<string, string>,
        delivery.appRowId,
      );
      server.log.info(`[webhook/github] ${result.message}`);
      reply.send(result);
    } catch (err: any) {
      server.log.error(`[webhook/github] Error: ${err.message}`);
      reply.status(500).send({ error: err.message });
    }
  });

  server.post("/api/webhooks/gitlab", async (req, reply) => {
    try {
      // Verify GitLab token
      const token = req.headers["x-gitlab-token"] as string | undefined;
      if (!webhookService.verifyGitLabToken(token)) {
        reply.status(401).send({ error: "Invalid webhook token" });
        return;
      }

      const result = await webhookService.handleGitLab(req.body);
      server.log.info(`[webhook/gitlab] ${result.message}`);
      reply.send(result);
    } catch (err: any) {
      server.log.error(`[webhook/gitlab] Error: ${err.message}`);
      reply.status(500).send({ error: err.message });
    }
  });

  server.post("/api/webhooks/generic", async (req, reply) => {
    try {
      // Authorized via the app's own webhook secret or the global
      // WEBHOOK_SECRET — never open to anonymous callers
      const token = req.headers["x-webhook-token"] as string | undefined;
      const result = await webhookService.handleGeneric(req.body, token);
      if (result.unauthorized) {
        reply.status(401).send({ error: result.message });
        return;
      }
      server.log.info(`[webhook/generic] ${result.message}`);
      reply.send(result);
    } catch (err: any) {
      reply.status(500).send({ error: err.message });
    }
  });

  // Startup checks
  const dockerOk = await isDockerAvailable();
  if (dockerOk) {
    server.log.info("Docker connection: OK");
    await ensureNetwork("deploykit-network");
    // Game servers are kept off deploykit-network; the API joins theirs for RCON.
    await ensureNetwork(GAME_NETWORK);
    await joinOwnContainer(GAME_NETWORK).catch((err) =>
      server.log.warn(`Could not join ${GAME_NETWORK}: ${err.message} — game consoles over RCON will fail`),
    );
    // Pre-warm Trivy's vuln DB so the first scanned deploy isn't slow.
    if (scanConfig.enabledByDefault) prewarmTrivyDb();
  } else {
    server.log.warn("Docker not available - container features disabled");
  }

  await server.ready();
  httpServer.listen(PORT, "0.0.0.0", () => {
    server.log.info(`DeployKit API running on http://localhost:${PORT}`);
    server.log.info(`Socket.IO on ws://localhost:${PORT}/ws`);
  });

  // Start workers
  // Advisory: a missing Compose plugin must not stop the API from serving
  // applications and databases, so this warns rather than throws.
  checkComposeSupport().catch(() => {});

  // Also warms the catalogue cache, which is the only thing that keeps the
  // Templates page populated if the registry goes down later.
  checkTemplateRegistry().catch(() => {});

  startDeployWorker();
  startComposeDeployWorker();
  startBackupWorker();
  startGameBackupWorker();
  void startTaskWorker();
  // Registers every task and backup cron with BullMQ, and drops schedules
  // whose row disappeared while this process was down.
  reconcileSchedules().catch((err) =>
    console.error("[scheduler] Reconcile failed:", err.message),
  );
  startMetricsScheduler();
  startMetricsRollupScheduler();
  startDiskScheduler();
  startAutoscaleScheduler();
  startImageCleanupScheduler();
  startAuditCleanupScheduler();
  startLogCollector();
  startLogCleanupScheduler();
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
