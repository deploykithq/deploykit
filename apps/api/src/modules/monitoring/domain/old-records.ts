/** Port: records that are only kept for a while. */
export interface OldRecords {
  /** Returns how many there were. */
  deleteBefore(date: Date): Promise<number>;
}
