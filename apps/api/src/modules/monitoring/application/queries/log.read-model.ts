import type { Page } from "@/modules/monitoring/application/page";

export interface LogFilter {
  serviceId: string;
  /** Anywhere in the line, in any case. */
  query?: string;
  level?: string;
  from?: Date;
  to?: Date;
}

/** Port: the lines that containers printed, newest first. */
export interface LogReadModel<TEntry> {
  search(filter: LogFilter, page: number): Promise<Page<TEntry>>;
}
