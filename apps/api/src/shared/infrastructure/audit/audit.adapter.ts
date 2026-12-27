import { auditLogs } from "../../../db/schema/index";

import type { DB } from "../../../db/index";
import type { AuditLog } from "../../application/audit.port";
import type { AuditActionT, ResourceTypeT } from "./audit-actions";

/** It never throws: a failure to log must not stop what was being done. */
export const createAuditLog = (db: DB): AuditLog<AuditActionT, ResourceTypeT> => ({
  async record({ user, ip, apiToken }, entry) {
    // An action taken with an API token records which one, so an agent's
    // actions can be told apart from its user's own.
    const metadata = apiToken
      ? { ...entry.metadata, apiToken: { id: apiToken.id, name: apiToken.name } }
      : entry.metadata;
    try {
      await db.insert(auditLogs).values({
        userId: user?.id ?? null,
        userEmail: user?.email ?? null,
        action: entry.action,
        resourceType: entry.resourceType ?? null,
        resourceId: entry.resourceId ?? null,
        resourceName: entry.resourceName ?? null,
        metadata: metadata ?? null,
        ip,
      });
    } catch (err) {
      console.error("[audit] Failed to write audit log:", err);
    }
  },
});
