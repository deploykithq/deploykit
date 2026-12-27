import type { AuditLog } from "../../../shared/application/audit.port";

export type ConfigAudit = AuditLog<"config.export" | "config.import", "project">;
