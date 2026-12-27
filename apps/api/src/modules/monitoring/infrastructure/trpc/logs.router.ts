import { protectedProcedure, router } from "@/trpc";
import { toDate } from "./to-date";
import { searchLogsDto } from "@/modules/monitoring/infrastructure/trpc/dto/logs.dto";

import type { SearchLogsHandler } from "@/modules/monitoring/application/queries/search-logs.handler";

export const createLogsRouter = <TEntry>(search: SearchLogsHandler<TEntry>) =>
  router({
    search: protectedProcedure
      .input(searchLogsDto)
      .query(({ ctx, input: { page, from, to, ...filter } }) =>
        search.execute(ctx, { ...filter, from: toDate(from), to: toDate(to) }, page),
      ),
  });
