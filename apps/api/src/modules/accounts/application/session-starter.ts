import type { PublicUser, User } from "@/modules/accounts/domain/user.entity";
import type { Sessions, SessionTokens } from "@/modules/accounts/domain/sessions";
import type { AccountsAudit } from "./accounts-audit";

export type StartedSession = SessionTokens & { user: PublicUser };

/** Logs a user in, once it is known to be them. */
export class SessionStarter {
  constructor(
    private readonly sessions: Sessions,
    private readonly audit: AccountsAudit,
  ) {}

  async start(
    user: User,
    ip: string,
    action: "auth.register" | "auth.login",
  ): Promise<StartedSession> {
    const tokens = await this.sessions.open(user.id);
    const { id, email, role } = user;
    await this.audit.record({ user: { id, email, role }, ip, apiToken: null }, { action });
    return { user: user.toPublic(), ...tokens };
  }
}
