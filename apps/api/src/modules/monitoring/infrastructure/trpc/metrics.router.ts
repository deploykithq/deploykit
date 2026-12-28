import { adminProcedure, operatorProcedure, protectedProcedure, router } from "@/trpc";
import {
  createRuleDto,
  deleteRuleDto,
  historyDto,
  listRulesDto,
  recentEventsDto,
  timeseriesDto,
  updateRuleDto,
} from "@/modules/monitoring/infrastructure/trpc/dto/metrics.dto";

import type { ManageAlertRulesHandler } from "@/modules/monitoring/application/commands/manage-alert-rules.handler";
import type { GetMetricsHandler } from "@/modules/monitoring/application/queries/get-metrics.handler";
import type { ListAlertsHandler } from "@/modules/monitoring/application/queries/list-alerts.handler";
import type { AlertRuleRepository } from "@/modules/monitoring/domain/alert-rule.repository";

const RECENT_EVENTS = 50;

interface MetricsHandlersI<TEvent> {
  metrics: GetMetricsHandler;
  manageRules: ManageAlertRulesHandler;
  rules: AlertRuleRepository;
  alerts: ListAlertsHandler<TEvent>;
}

/** Each handler checks the caller's role in the project of the service. */
export const createMetricsRouter = <TEvent>(handlers: MetricsHandlersI<TEvent>) =>
  router({
    history: protectedProcedure
      .input(historyDto)
      .query(({ ctx, input }) => handlers.metrics.history(ctx, input.serviceId)),

    timeseries: protectedProcedure
      .input(timeseriesDto)
      .query(({ ctx, input }) => handlers.metrics.timeseries(ctx, input.serviceId, input.range)),

    listRules: protectedProcedure.input(listRulesDto).query(({ ctx, input }) =>
      // The type only narrows down the service's.
      handlers.alerts.rules(ctx, input?.serviceId ? input : {}),
    ),

    createRule: operatorProcedure
      .input(createRuleDto)
      .mutation(({ ctx, input }) => handlers.manageRules.create(ctx, input)),

    updateRule: operatorProcedure
      .input(updateRuleDto)
      .mutation(({ ctx, input: { id, ...changes } }) =>
        handlers.manageRules.update(ctx, id, changes),
      ),

    deleteRule: adminProcedure.input(deleteRuleDto).mutation(async ({ input }) => {
      await handlers.rules.delete(input.id);
      return { success: true };
    }),

    recentEvents: protectedProcedure
      .input(recentEventsDto)
      .query(({ ctx, input }) =>
        handlers.alerts.events(ctx, input ?? {}, input?.limit ?? RECENT_EVENTS),
      ),

    alertStats: protectedProcedure.query(({ ctx }) => handlers.alerts.totals(ctx)),
  });
