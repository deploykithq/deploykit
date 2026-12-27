import { DomainError } from "../../../../shared/domain/errors";
import { findUser } from "../find-user";

import type { PasswordHasher } from "../../domain/password-hasher";
import type { UserRepository } from "../../domain/user.repository";
import type { AccountsAudit } from "../accounts-audit";
import type { ChangePasswordCommand } from "./change-password.command";

export class ChangePasswordHandler {
  constructor(
    private readonly users: UserRepository,
    private readonly passwords: PasswordHasher,
    private readonly audit: AccountsAudit,
  ) {}

  async execute({ actor, currentPassword, newPassword }: ChangePasswordCommand): Promise<void> {
    const user = await findUser(this.users, actor.user.id);
    if (!(await this.passwords.matches(currentPassword, user.password))) {
      // Not UNAUTHORIZED, on which the web logs the user out.
      throw new DomainError("BAD_REQUEST", "Current password is incorrect");
    }
    user.changePassword(await this.passwords.hash(newPassword));
    await this.users.save(user);
    await this.audit.record(actor, { action: "auth.change_password" });
  }
}
