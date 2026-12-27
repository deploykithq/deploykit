import { DomainError } from "../../../../shared/domain/errors";
import { findUser } from "../find-user";

import type { PasswordHasher } from "../../domain/password-hasher";
import type { Sessions } from "../../domain/sessions";
import type { UserRepository } from "../../domain/user.repository";
import type { AccountsAudit } from "../accounts-audit";
import type { ResetPasswordCommand } from "./reset-password.command";

/** For whoever forgot theirs. One's own takes knowing the current one. */
export class ResetPasswordHandler {
  constructor(
    private readonly users: UserRepository,
    private readonly passwords: PasswordHasher,
    private readonly sessions: Sessions,
    private readonly audit: AccountsAudit,
  ) {}

  async execute({ actor, userId, newPassword }: ResetPasswordCommand): Promise<void> {
    if (userId === actor.user.id) {
      throw new DomainError("BAD_REQUEST", "Use the Change Password form for your own account");
    }
    const user = await findUser(this.users, userId);
    user.changePassword(await this.passwords.hash(newPassword));
    await this.users.save(user);
    await this.sessions.closeAll(user.id);
    await this.audit.record(actor, {
      action: "user.reset_password",
      resourceType: "user",
      resourceId: user.id,
      resourceName: user.email,
    });
  }
}
