import { logAction } from "../../lib/audit/audit";

import type { DB } from "../../db/index";
import type { AuditActionT, ResourceTypeT } from "../../lib/audit/index";
import type { AuditLog } from "../application/audit.port";

export const createAuditLog = (db: DB): AuditLog<AuditActionT, ResourceTypeT> => ({
  record: ({ user, ip, apiToken }, entry) => logAction({ db, user, ip, apiToken }, entry),
});
