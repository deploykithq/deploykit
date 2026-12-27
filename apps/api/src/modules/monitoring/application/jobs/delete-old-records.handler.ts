import type { OldRecords } from "@/modules/monitoring/domain/old-records";

const DAY_MS = 24 * 60 * 60 * 1000;

export class DeleteOldRecordsHandler {
  constructor(
    private readonly records: OldRecords,
    private readonly days: number,
  ) {}

  /** Returns how many it deleted. */
  execute(): Promise<number> {
    return this.records.deleteBefore(new Date(Date.now() - this.days * DAY_MS));
  }
}
