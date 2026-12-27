export interface AlertTotals {
  openAlerts: number;
  totalEvents: number;
  activeRules: number;
}

/** Port: the alerts that were raised. */
export interface AlertReadModel<TEvent> {
  /** Newest first. */
  recent(filter: { serviceId?: string; onlyOpen?: boolean }, limit: number): Promise<TEvent[]>;
  totals(): Promise<AlertTotals>;
}
