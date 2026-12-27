import { inArray, or } from "drizzle-orm";

import { applications, composeServices, databases, gameServers } from "../../../../db/schema/index";

import type { SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { DB } from "../../../../db/index";

/** Whether the column holds the id of a service of these projects. No limit if null. */
export const isServiceOf = (
  db: DB,
  column: PgColumn,
  projectIds: string[] | null,
): SQL | undefined =>
  projectIds
    ? or(
        ...[applications, databases, composeServices, gameServers].map((table) =>
          inArray(
            column,
            db.select({ id: table.id }).from(table).where(inArray(table.projectId, projectIds)),
          ),
        ),
      )
    : undefined;
