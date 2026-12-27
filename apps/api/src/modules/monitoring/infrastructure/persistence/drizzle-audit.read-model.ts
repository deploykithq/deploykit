import { and, desc, eq, gte, like, lte, or } from "drizzle-orm";

import { auditLogs } from "../../../../db/schema/index";
import { paginate } from "./paginate";

import type { DB } from "../../../../db/index";
import type { AuditLogT } from "../../../../db/schema/index";
import type { Page } from "../../application/page";
import type {
  AuditFilter,
  AuditReadModel,
  AuditTotals,
} from "../../application/queries/audit.read-model";

const PAGE_SIZE = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

export class DrizzleAuditReadModel implements AuditReadModel<AuditLogT> {
  constructor(private readonly db: DB) {}

  list(filter: AuditFilter, page: number): Promise<Page<AuditLogT>> {
    const { userId, resourceType, action, search, from, to } = filter;
    const where = and(
      userId ? eq(auditLogs.userId, userId) : undefined,
      resourceType ? eq(auditLogs.resourceType, resourceType) : undefined,
      action ? like(auditLogs.action, `${action}%`) : undefined,
      search
        ? or(
            like(auditLogs.userEmail, `%${search}%`),
            like(auditLogs.resourceName, `%${search}%`),
            like(auditLogs.action, `%${search}%`),
          )
        : undefined,
      from ? gte(auditLogs.createdAt, from) : undefined,
      to ? lte(auditLogs.createdAt, to) : undefined,
    );
    return paginate(
      page,
      PAGE_SIZE,
      (limit, offset) =>
        this.db.query.auditLogs.findMany({
          where,
          orderBy: [desc(auditLogs.createdAt)],
          limit,
          offset,
        }),
      () => this.db.$count(auditLogs, where),
    );
  }

  async totals(): Promise<AuditTotals> {
    const since = (days: number) => gte(auditLogs.createdAt, new Date(Date.now() - days * DAY_MS));
    const [last24h, last7d, deployments7d] = await Promise.all([
      this.db.$count(auditLogs, since(1)),
      this.db.$count(auditLogs, since(7)),
      this.db.$count(auditLogs, and(since(7), like(auditLogs.action, "application.deploy%"))),
    ]);
    return { last24h, last7d, deployments7d };
  }
}
