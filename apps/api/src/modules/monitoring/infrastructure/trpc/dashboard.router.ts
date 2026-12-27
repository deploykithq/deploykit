import { protectedProcedure, router } from "@/trpc";

import type { DashboardProject } from "@/modules/monitoring/application/queries/dashboard.read-model";
import type { GetDashboardHandler } from "@/modules/monitoring/application/queries/get-dashboard.handler";

export const createDashboardRouter = <
  TProject extends DashboardProject,
  TServer extends { status: string },
  TDeployment,
  TActivity,
>(
  dashboard: GetDashboardHandler<TProject, TServer, TDeployment, TActivity>,
) => router({ summary: protectedProcedure.query(({ ctx }) => dashboard.execute(ctx)) });
