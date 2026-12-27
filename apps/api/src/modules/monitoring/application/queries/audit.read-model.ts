import type { Page } from "@/modules/monitoring/application/page";

export interface AuditFilter {
  userId?: string;
  resourceType?: string;
  /** How it starts: "application" is all that was done to applications. */
  action?: string;
  /** In the user, the resource or the action. */
  search?: string;
  from?: Date;
  to?: Date;
}

export interface AuditTotals {
  last24h: number;
  last7d: number;
  deployments7d: number;
}

/** Port: what users did, newest first. */
export interface AuditReadModel<TEntry> {
  list(filter: AuditFilter, page: number): Promise<Page<TEntry>>;
  totals(): Promise<AuditTotals>;
}
