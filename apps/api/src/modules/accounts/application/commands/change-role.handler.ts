import { DomainError } from "@/shared/domain/errors";
import { findUser } from "@/modules/accounts/application/find-user";

import type { PublicUser } from "@/modules/accounts/domain/user.entity";
import type { UserRepository } from "@/modules/accounts/domain/user.repository";
import type { AccountsAudit } from "@/modules/accounts/application/accounts-audit";
import type { ChangeRoleCommand } from "./change-role.command";

/** Not one's own, so that there is always an admin left. */
export class ChangeRoleHandler {
  constructor(
    private readonly users: UserRepository,
    private readonly audit: AccountsAudit,
  ) {}

  async execute({ actor, userId, role }: ChangeRoleCommand): Promise<PublicUser> {
    if (userId === actor.user.id) {
      throw new DomainError("BAD_REQUEST", "Cannot change your own role");
    }
    const user = await findUser(this.users, userId);
    user.changeRole(role);
    await this.users.save(user);
    await this.audit.record(actor, {
      action: "user.update_role",
      resourceType: "user",
      resourceId: user.id,
      resourceName: user.email,
      metadata: { newRole: role },
    });
    return user.toPublic();
  }
}
