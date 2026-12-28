/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import { auditLogs, containerLogs } from "@/db/schema/index";
import { redis } from "@/shared/infrastructure/redis/redis";
import { repeat, repeatDaily } from "@/shared/infrastructure/schedule";
import { projectAccess, serviceRole } from "@/modules/projects/projects.api";
import { ManageAlertRulesHandler } from "@/modules/monitoring/application/commands/manage-alert-rules.handler";
import { AlertWatcher } from "@/modules/monitoring/application/jobs/alert-watcher";
import { CollectLogsHandler } from "@/modules/monitoring/application/jobs/collect-logs.handler";
import { DeleteOldRecordsHandler } from "@/modules/monitoring/application/jobs/delete-old-records.handler";
import { MeasureDiskHandler } from "@/modules/monitoring/application/jobs/measure-disk.handler";
import { RollUpMetricsHandler } from "@/modules/monitoring/application/jobs/roll-up-metrics.handler";
import { SampleServicesHandler } from "@/modules/monitoring/application/jobs/sample-services.handler";
import { GetDashboardHandler } from "@/modules/monitoring/application/queries/get-dashboard.handler";
import { GetMetricsHandler } from "@/modules/monitoring/application/queries/get-metrics.handler";
import { GetStatusPageHandler } from "@/modules/monitoring/application/queries/get-status-page.handler";
import { ListAlertsHandler } from "@/modules/monitoring/application/queries/list-alerts.handler";
import { SearchLogsHandler } from "@/modules/monitoring/application/queries/search-logs.handler";
import { DrizzleAlertRuleRepository } from "@/modules/monitoring/infrastructure/persistence/drizzle-alert-rule.repository";
import { DrizzleAlertRepository } from "@/modules/monitoring/infrastructure/persistence/drizzle-alert.repository";
import { DrizzleAlertReadModel } from "@/modules/monitoring/infrastructure/persistence/drizzle-alert.read-model";
import { DrizzleAuditReadModel } from "@/modules/monitoring/infrastructure/persistence/drizzle-audit.read-model";
import { DrizzleDashboardReadModel } from "@/modules/monitoring/infrastructure/persistence/drizzle-dashboard.read-model";
import { DrizzleLogReadModel } from "@/modules/monitoring/infrastructure/persistence/drizzle-log.read-model";
import { DrizzleMetricHistory } from "@/modules/monitoring/infrastructure/persistence/drizzle-metric-history";
import { DrizzleMetricsReadModel } from "@/modules/monitoring/infrastructure/persistence/drizzle-metrics.read-model";
import { DrizzleOldRecords } from "@/modules/monitoring/infrastructure/persistence/drizzle-old-records";
import { DrizzleRunningServices } from "@/modules/monitoring/infrastructure/persistence/drizzle-running-services";
import { DrizzleStatusPageReadModel } from "@/modules/monitoring/infrastructure/persistence/drizzle-status-page.read-model";
import { dockerContainers as containers } from "@/modules/monitoring/infrastructure/runtime/docker-containers";
import {
  dockerLogStreams,
  ensureLogStream,
  flushLogBuffer,
  isCollected,
  stopLogStream,
} from "@/modules/monitoring/infrastructure/runtime/docker-log-streams";
import { notifierAlertNews } from "@/modules/monitoring/infrastructure/runtime/notifier-alert-news";
import { RedisSampleStore } from "@/modules/monitoring/infrastructure/runtime/redis-sample-store";
import { RedisTurns } from "@/modules/monitoring/infrastructure/runtime/redis-turns";
import { socketMetricsFeed } from "@/modules/monitoring/infrastructure/runtime/socket-metrics-feed";
import { createAuditRouter } from "@/modules/monitoring/infrastructure/trpc/audit.router";
import { createDashboardRouter } from "@/modules/monitoring/infrastructure/trpc/dashboard.router";
import { createLogsRouter } from "@/modules/monitoring/infrastructure/trpc/logs.router";
import { createMetricsRouter } from "@/modules/monitoring/infrastructure/trpc/metrics.router";
import { createStatusPageRouter } from "@/modules/monitoring/infrastructure/trpc/status-page.router";

import type { ServiceAccess } from "@/modules/monitoring/domain/service-access";

const access: ServiceAccess = { roleOn: serviceRole };
const samples = new RedisSampleStore(redis);
const rules = new DrizzleAlertRuleRepository(db);

export const metricsRouter = createMetricsRouter({
  metrics: new GetMetricsHandler(access, samples, new DrizzleMetricsReadModel(db)),
  manageRules: new ManageAlertRulesHandler(access, rules),
  rules,
  alerts: new ListAlertsHandler(projectAccess, access, rules, new DrizzleAlertReadModel(db)),
});

export const logsRouter = createLogsRouter(
  new SearchLogsHandler(access, new DrizzleLogReadModel(db)),
);

export const auditRouter = createAuditRouter(new DrizzleAuditReadModel(db));

export const statusRouter = createStatusPageRouter(
  new GetStatusPageHandler(new DrizzleStatusPageReadModel(db)),
);

export const dashboardRouter = createDashboardRouter(
  new GetDashboardHandler(projectAccess, new DrizzleDashboardReadModel(db)),
);

const services = new DrizzleRunningServices(db);
const turns = new RedisTurns(redis);

export const startMetricsScheduler = (): void => {
  const watcher = new AlertWatcher(
    rules,
    new DrizzleAlertRepository(db),
    new RedisTurns(redis, "alert:cooldown:"),
    notifierAlertNews,
  );
  const job = new SampleServicesHandler(services, containers, samples, socketMetricsFeed, watcher);
  repeat({ name: "metrics", firstAfter: 5, every: 30, run: () => job.execute() });
};

export const startMetricsRollupScheduler = (): void => {
  const history = new DrizzleMetricHistory(db, {
    minutesForHours: Number(process.env.METRICS_RAW_RETENTION_HOURS) || 48,
    hoursForDays: Number(process.env.METRICS_HISTORY_RETENTION_DAYS) || 90,
  });
  const job = new RollUpMetricsHandler(services, samples, history, turns);
  repeat({ name: "metrics-rollup", firstAfter: 35, every: 60, run: () => job.execute() });
};

export const startDiskScheduler = (): void => {
  const job = new MeasureDiskHandler(services, containers, samples, turns);
  repeat({ name: "disk", firstAfter: 20, every: 5 * 60, run: () => job.execute() });
};

export const startLogCollector = (): void => {
  const job = new CollectLogsHandler(services, containers, dockerLogStreams);
  repeat({ name: "log-flush", every: 2, run: flushLogBuffer });
  repeat({ name: "log-collector", firstAfter: 8, every: 15, run: () => job.execute() });
};

const SIX_HOURS_SEC = 6 * 3600;

export const startLogCleanupScheduler = (): void => {
  const days = Number(process.env.LOG_RETENTION_DAYS) || 7;
  const job = new DeleteOldRecordsHandler(new DrizzleOldRecords(db, containerLogs), days);
  const run = async () => {
    if (await turns.take("logs:cleanup:lock", SIX_HOURS_SEC)) await job.execute();
  };
  repeat({ name: "log-cleanup", firstAfter: 90, every: SIX_HOURS_SEC, run });
};

export const startAuditCleanupScheduler = (): void => {
  const days = parseInt(process.env.AUDIT_RETENTION_DAYS || "90", 10);
  const job = new DeleteOldRecordsHandler(new DrizzleOldRecords(db, auditLogs), days);
  repeatDaily("audit-cleanup", 4, async () => {
    console.log(`[audit-cleanup] Deleted ${await job.execute()} entries older than ${days} days`);
  });
};

/** For the socket: a container that is not collected is followed while somebody looks. */
export const logViewers = {
  onLogsSubscribed: (containerId: string) => ensureLogStream(containerId),
  onLogsUnsubscribed: (containerId: string, roomEmpty: boolean) => {
    if (roomEmpty && !isCollected(containerId)) stopLogStream(containerId);
  },
};
