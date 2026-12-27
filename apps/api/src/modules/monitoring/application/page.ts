/** One page of a longer list. */
export interface Page<TEntry> {
  entries: TEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
