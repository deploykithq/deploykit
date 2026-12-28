import { and, desc, eq, gte, ilike, lte } from "drizzle-orm";

import { containerLogs } from "@/db/schema/index";
import { paginate } from "./paginate";

import type { DB } from "@/db/index";
import type { ContainerLogRowT } from "@/db/schema/index";
import type { Page } from "@/modules/monitoring/application/page";
import type {
  LogFilter,
  LogReadModel,
} from "@/modules/monitoring/application/queries/log.read-model";

const PAGE_SIZE = 100;

export class DrizzleLogReadModel implements LogReadModel<ContainerLogRowT> {
  constructor(private readonly db: DB) {}

  search(filter: LogFilter, page: number): Promise<Page<ContainerLogRowT>> {
    const { serviceId, query, level, from, to } = filter;
    const where = and(
      eq(containerLogs.serviceId, serviceId),
      query ? ilike(containerLogs.message, `%${query}%`) : undefined,
      level ? eq(containerLogs.level, level) : undefined,
      from ? gte(containerLogs.timestamp, from) : undefined,
      to ? lte(containerLogs.timestamp, to) : undefined,
    );
    return paginate(
      page,
      PAGE_SIZE,
      (limit, offset) =>
        this.db.query.containerLogs.findMany({
          where,
          orderBy: [desc(containerLogs.timestamp)],
          limit,
          offset,
        }),
      () => this.db.$count(containerLogs, where),
    );
  }
}
