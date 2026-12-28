import { DomainError } from "@/shared/domain/errors";

import type { UserRepository } from "@/modules/accounts/domain/user.repository";
import type { AccountsAudit } from "@/modules/accounts/application/accounts-audit";
import type { DeleteUserCommand } from "./delete-user.command";

/** Deleting one that is already gone is not an error. */
export class DeleteUserHandler {
  constructor(
    private readonly users: UserRepository,
    private readonly audit: AccountsAudit,
  ) {}

  async execute({ actor, userId }: DeleteUserCommand): Promise<void> {
    if (userId === actor.user.id) {
      throw new DomainError("BAD_REQUEST", "Cannot delete your own account");
    }
    const user = await this.users.findById(userId);
    await this.users.delete(userId);
    await this.audit.record(actor, {
      action: "user.delete",
      resourceType: "user",
      resourceId: userId,
      resourceName: user?.email,
    });
  }
}
