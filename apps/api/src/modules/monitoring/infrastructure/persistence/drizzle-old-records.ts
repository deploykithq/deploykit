import { lt } from "drizzle-orm";

import type { DB } from "../../../../db/index";
import type { auditLogs, containerLogs } from "../../../../db/schema/index";
import type { OldRecords } from "../../domain/old-records";

/** Of any table that says when each row was written. */
export class DrizzleOldRecords implements OldRecords {
  constructor(
    private readonly db: DB,
    private readonly table: typeof auditLogs | typeof containerLogs,
  ) {}

  async deleteBefore(date: Date): Promise<number> {
    const result = await this.db.delete(this.table).where(lt(this.table.createdAt, date));
    return result.count ?? 0;
  }
}
