import { eq, sql } from "drizzle-orm";

import { deployments } from "@/db/schema/index";
import { redactSecrets } from "@/shared/infrastructure/security/redact";
import { emitDeployLog } from "@/shared/infrastructure/realtime/socket";

import type { DB } from "@/db/index";

/**
 * Shows what a deployment prints as it comes and keeps it, without secrets. It
 * is added in SQL, one piece after another: read and written back from here,
 * two at once would lose one. A piece that cannot be stored stops nothing.
 */
export const deploymentLog = (
  db: DB,
  deploymentId: string,
  column: "buildLogs" | "deployLogs",
): ((text: string) => void) => {
  let written: Promise<unknown> = Promise.resolve();
  return (text) => {
    const safe = redactSecrets(text);
    emitDeployLog(deploymentId, safe);
    const add = () =>
      db
        .update(deployments)
        .set({ [column]: sql`coalesce(${deployments[column]}, '') || ${safe}` })
        .where(eq(deployments.id, deploymentId));
    written = written.then(add).catch(() => {});
  };
};
