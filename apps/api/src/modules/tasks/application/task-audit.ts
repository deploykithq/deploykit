import type { AuditLog } from "../../../shared/application/audit.port";

export type TaskAudit = AuditLog<
  "task.create" | "task.update" | "task.delete" | "task.run" | "task.run_adhoc",
  "task"
>;
