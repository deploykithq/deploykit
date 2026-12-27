import type { AuditLog } from "../../../shared/application/audit.port";

export type AccountsAudit = AuditLog<
  | "auth.register"
  | "auth.login"
  | "auth.logout"
  | "auth.change_password"
  | "auth.update_profile"
  | "user.create"
  | "user.update_role"
  | "user.reset_password"
  | "user.delete"
  | "api_token.create"
  | "api_token.revoke",
  "user" | "api_token"
>;
