import type { AuditLog } from "../../../shared/application/audit.port";

export type ServerAudit = AuditLog<"server.create" | "server.update" | "server.delete", "server">;

export type SshKeyAudit = AuditLog<
  "ssh_key.create" | "ssh_key.update" | "ssh_key.delete",
  "ssh_key"
>;
