import type { Sessions } from "@/modules/accounts/domain/sessions";
import type { AccountsAudit } from "@/modules/accounts/application/accounts-audit";
import type { LogoutCommand } from "./logout.command";

export class LogoutHandler {
  constructor(
    private readonly sessions: Sessions,
    private readonly audit: AccountsAudit,
  ) {}

  async execute({ actor, refreshToken }: LogoutCommand): Promise<void> {
    await this.sessions.close(refreshToken);
    await this.audit.record(actor, { action: "auth.logout" });
  }
}
