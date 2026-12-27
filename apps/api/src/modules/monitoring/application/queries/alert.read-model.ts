export interface AlertTotals {
  openAlerts: number;
  totalEvents: number;
  activeRules: number;
}

/**
 * Port: the alerts that were raised. Of the services of these projects, or of
 * all if null.
 */
export interface AlertReadModel<TEvent> {
  /** Newest first. */
  recent(
    filter: { serviceId?: string; onlyOpen?: boolean },
    projectIds: string[] | null,
    limit: number,
  ): Promise<TEvent[]>;
  totals(projectIds: string[] | null): Promise<AlertTotals>;
}
