import { DomainError } from "@/shared/domain/errors";
import { findUser } from "@/modules/accounts/application/find-user";

import type { PasswordHasher } from "@/modules/accounts/domain/password-hasher";
import type { Sessions, SessionTokens } from "@/modules/accounts/domain/sessions";
import type { UserRepository } from "@/modules/accounts/domain/user.repository";
import type { AccountsAudit } from "@/modules/accounts/application/accounts-audit";
import type { ChangePasswordCommand } from "./change-password.command";

/** It logs the user out everywhere, but for a new session where it was done. */
export class ChangePasswordHandler {
  constructor(
    private readonly users: UserRepository,
    private readonly passwords: PasswordHasher,
    private readonly sessions: Sessions,
    private readonly audit: AccountsAudit,
  ) {}

  async execute({
    actor,
    currentPassword,
    newPassword,
  }: ChangePasswordCommand): Promise<SessionTokens> {
    const user = await findUser(this.users, actor.user.id);
    if (!(await this.passwords.matches(currentPassword, user.password))) {
      // Not UNAUTHORIZED, on which the web logs the user out.
      throw new DomainError("BAD_REQUEST", "Current password is incorrect");
    }
    user.changePassword(await this.passwords.hash(newPassword));
    await this.users.save(user);
    await this.sessions.closeAll(user.id);
    await this.audit.record(actor, { action: "auth.change_password" });
    return this.sessions.open(user.id);
  }
}
