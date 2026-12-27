import "./shared/infrastructure/env-file";

import { createServer } from "http";
import Fastify from "fastify";
import cors from "@fastify/cors";
import {
  fastifyTRPCPlugin,
  type FastifyTRPCPluginOptions,
} from "@trpc/server/adapters/fastify";
import { appRouter, type AppRouter } from "./routers/index";
import { createContext } from "./trpc";
import { isDockerAvailable, ensureNetwork, joinOwnContainer } from "./shared/infrastructure/docker/docker-daemon";
import { GAME_NETWORK } from "./modules/game-servers/game-servers.api";
import { initSocket } from "./shared/infrastructure/realtime/socket";
import { userOfAccessToken } from "./modules/accounts/accounts.api";
import {
  checkComposeSupport,
  checkTemplateRegistry,
  startComposeDeployWorker,
} from "./modules/compose/compose.module";
import { restoreBackupSchedules, startBackupWorker } from "./modules/databases/databases.module";
import {
  registerGameFileRoutes,
  restoreGameBackupSchedules,
  startGameBackupWorker,
} from "./modules/game-servers/game-servers.module";
import { restoreTaskSchedules, startTaskWorker } from "./modules/tasks/tasks.module";
import { registerTerminal } from "./modules/terminal/terminal.module";
import {
  prewarmImageScanner,
  startAutoscaleScheduler,
  startDeployWorker,
} from "./modules/applications/applications.module";
import {
  logViewers,
  startAuditCleanupScheduler,
  startDiskScheduler,
  startLogCleanupScheduler,
  startLogCollector,
  startMetricsRollupScheduler,
  startMetricsScheduler,
} from "./modules/monitoring/monitoring.module";
import {
  canViewDeployment,
  canViewService,
  canViewTaskRun,
} from "./modules/projects/projects.api";
import { startImageCleanupScheduler } from "./modules/servers/servers.module";
import { registerJsonParser, registerWebhookRoutes } from "./modules/webhooks/webhooks.module";
import { addRequestGuards, DEFAULT_BODY_LIMIT } from "./shared/infrastructure/http/request-guards";
import { addSecurityHeaders } from "./shared/infrastructure/http/security-headers";
import { checkSecrets } from "./shared/infrastructure/security/check-secrets";

const PORT = parseInt(process.env.API_PORT || "3001", 10);

async function main() {
  // Fail fast on weak/placeholder secrets (prod) or warn (dev)
  checkSecrets();

  // Create HTTP server first, then attach Fastify + Socket.IO
  const httpServer = createServer();

  const server = Fastify({
    logger: true,
    bodyLimit: DEFAULT_BODY_LIMIT, // 1 MiB cap on request bodies
    trustProxy: process.env.TRUST_PROXY === "true",
    serverFactory: (handler) => {
      httpServer.on("request", handler);
      return httpServer;
    },
  });

  // Socket.IO (attach before Fastify starts). Auth + room authorization
  // live in shared/infrastructure/realtime; log streaming is wired in via hooks.
  // The log collector owns streams for running containers (continuous capture).
  // These hooks only cover the fallback case: a user viewing logs of a container
  // the collector doesn't track (e.g. stopped/crashed). We never tear down a
  // collected stream on unsubscribe.
  initSocket(httpServer, {
    access: { userOf: userOfAccessToken, canViewDeployment, canViewService, canViewTaskRun },
    logViewers,
    gateways: [registerTerminal],
  });

  // Plugins
  await server.register(cors, {
    origin: process.env.WEB_URL || "http://localhost:5173",
    credentials: true,
  });

  addSecurityHeaders(server);
  addRequestGuards(server);
  registerJsonParser(server);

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

  registerWebhookRoutes(server);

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
    prewarmImageScanner();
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
  // Puts every cron in step with the database, each kind on its own.
  for (const restore of [
    restoreTaskSchedules,
    restoreBackupSchedules,
    restoreGameBackupSchedules,
  ]) {
    restore().catch((err) => console.error("[scheduler] Restore failed:", err.message));
  }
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
