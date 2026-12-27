import { eq } from "drizzle-orm";

import type { SQL } from "drizzle-orm";
import type { scheduledTasks, taskRuns } from "../../../../db/schema/index";
import type { TaskTarget } from "../../domain/task-target";

/** Of the whole service: a stack's include those of all its services. */
export const ownedBy = (
  table: typeof scheduledTasks | typeof taskRuns,
  { kind, id }: TaskTarget,
): SQL => {
  if (kind === "application") return eq(table.applicationId, id);
  return kind === "compose" ? eq(table.composeServiceId, id) : eq(table.databaseId, id);
};
