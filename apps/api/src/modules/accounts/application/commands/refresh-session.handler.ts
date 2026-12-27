import { findUser } from "@/modules/accounts/application/find-user";

import type { Sessions } from "@/modules/accounts/domain/sessions";
import type { UserRepository } from "@/modules/accounts/domain/user.repository";
import type { StartedSession } from "@/modules/accounts/application/session-starter";

/** Trades a refresh token for a new pair. The old one is of no more use. */
export class RefreshSessionHandler {
  constructor(
    private readonly users: UserRepository,
    private readonly sessions: Sessions,
  ) {}

  async execute(refreshToken: string): Promise<StartedSession> {
    const user = await findUser(this.users, await this.sessions.userOf(refreshToken));
    await this.sessions.close(refreshToken);
    return { user: user.toPublic(), ...(await this.sessions.open(user.id)) };
  }
}
