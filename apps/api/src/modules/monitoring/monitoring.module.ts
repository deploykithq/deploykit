/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "../../db/index";
import { canViewService } from "../../lib/socket-auth";
import { getHistory } from "../../services/metrics";
import { projectAccess } from "../projects/infrastructure/persistence/drizzle-project-access";
import { ManageAlertRulesHandler } from "./application/commands/manage-alert-rules.handler";
import { GetDashboardHandler } from "./application/queries/get-dashboard.handler";
import { GetMetricsHandler } from "./application/queries/get-metrics.handler";
import { GetStatusPageHandler } from "./application/queries/get-status-page.handler";
import { SearchLogsHandler } from "./application/queries/search-logs.handler";
import { DrizzleAlertRuleRepository } from "./infrastructure/persistence/drizzle-alert-rule.repository";
import { DrizzleAlertReadModel } from "./infrastructure/persistence/drizzle-alert.read-model";
import { DrizzleAuditReadModel } from "./infrastructure/persistence/drizzle-audit.read-model";
import { DrizzleDashboardReadModel } from "./infrastructure/persistence/drizzle-dashboard.read-model";
import { DrizzleLogReadModel } from "./infrastructure/persistence/drizzle-log.read-model";
import { DrizzleMetricsReadModel } from "./infrastructure/persistence/drizzle-metrics.read-model";
import { DrizzleStatusPageReadModel } from "./infrastructure/persistence/drizzle-status-page.read-model";
import { createAuditRouter } from "./infrastructure/trpc/audit.router";
import { createDashboardRouter } from "./infrastructure/trpc/dashboard.router";
import { createLogsRouter } from "./infrastructure/trpc/logs.router";
import { createMetricsRouter } from "./infrastructure/trpc/metrics.router";
import { createStatusPageRouter } from "./infrastructure/trpc/status-page.router";

import type { LiveMetrics } from "./domain/live-metrics";
import type { ServiceAccess } from "./domain/service-access";

/** `canViewService` wants the whole user, but only reads these. */
const access: ServiceAccess = {
  canView: (user, serviceId) =>
    canViewService(user as Parameters<typeof canViewService>[0], serviceId),
};
const live: LiveMetrics = { of: getHistory };
const rules = new DrizzleAlertRuleRepository(db);

export const metricsRouter = createMetricsRouter({
  metrics: new GetMetricsHandler(access, live, new DrizzleMetricsReadModel(db)),
  manageRules: new ManageAlertRulesHandler(rules),
  rules,
  alerts: new DrizzleAlertReadModel(db),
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
