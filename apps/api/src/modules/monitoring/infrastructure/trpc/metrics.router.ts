import { adminProcedure, operatorProcedure, protectedProcedure, router } from "../../../../trpc";
import {
  createRuleDto,
  deleteRuleDto,
  historyDto,
  listRulesDto,
  recentEventsDto,
  timeseriesDto,
  updateRuleDto,
} from "./dto/metrics.dto";

import type { ManageAlertRulesHandler } from "../../application/commands/manage-alert-rules.handler";
import type { AlertReadModel } from "../../application/queries/alert.read-model";
import type { GetMetricsHandler } from "../../application/queries/get-metrics.handler";
import type { AlertRuleRepository } from "../../domain/alert-rule.repository";

const RECENT_EVENTS = 50;

interface MetricsHandlersI<TEvent> {
  metrics: GetMetricsHandler;
  manageRules: ManageAlertRulesHandler;
  rules: AlertRuleRepository;
  alerts: AlertReadModel<TEvent>;
}

/** Alerts belong to the instance: the global role alone decides about them. */
export const createMetricsRouter = <TEvent>(handlers: MetricsHandlersI<TEvent>) =>
  router({
    history: protectedProcedure
      .input(historyDto)
      .query(({ ctx, input }) => handlers.metrics.history(ctx, input.serviceId)),

    timeseries: protectedProcedure
      .input(timeseriesDto)
      .query(({ ctx, input }) => handlers.metrics.timeseries(ctx, input.serviceId, input.range)),

    listRules: protectedProcedure.input(listRulesDto).query(({ input }) =>
      // The type only narrows down the service's.
      handlers.rules.list(input?.serviceId ? input : {}),
    ),

    createRule: operatorProcedure
      .input(createRuleDto)
      .mutation(({ input }) => handlers.manageRules.create(input)),

    updateRule: operatorProcedure
      .input(updateRuleDto)
      .mutation(({ input: { id, ...changes } }) => handlers.manageRules.update(id, changes)),

    deleteRule: adminProcedure.input(deleteRuleDto).mutation(async ({ input }) => {
      await handlers.rules.delete(input.id);
      return { success: true };
    }),

    recentEvents: protectedProcedure
      .input(recentEventsDto)
      .query(({ input }) => handlers.alerts.recent(input ?? {}, input?.limit ?? RECENT_EVENTS)),

    alertStats: protectedProcedure.query(() => handlers.alerts.totals()),
  });
