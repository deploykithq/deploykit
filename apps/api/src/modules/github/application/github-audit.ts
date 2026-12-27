import type { AuditLog } from "../../../shared/application/audit.port";

export type GithubAudit = AuditLog<
  "github_app.create" | "github_app.sync" | "github_app.delete",
  "github_app"
>;
