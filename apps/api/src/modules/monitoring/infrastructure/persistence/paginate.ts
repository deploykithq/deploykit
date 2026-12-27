import type { Page } from "@/modules/monitoring/application/page";

/** `list` takes a limit and an offset. */
export const paginate = async <TEntry>(
  page: number,
  pageSize: number,
  list: (limit: number, offset: number) => Promise<TEntry[]>,
  count: () => Promise<number>,
): Promise<Page<TEntry>> => {
  const [entries, total] = await Promise.all([list(pageSize, (page - 1) * pageSize), count()]);
  return { entries, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
};
