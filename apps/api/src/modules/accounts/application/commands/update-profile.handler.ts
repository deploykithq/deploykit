import { assertEmailIsFree, findUser } from "@/modules/accounts/application/find-user";

import type { PublicUser } from "@/modules/accounts/domain/user.entity";
import type { UserRepository } from "@/modules/accounts/domain/user.repository";
import type { AccountsAudit } from "@/modules/accounts/application/accounts-audit";
import type { UpdateProfileCommand } from "./update-profile.command";

export class UpdateProfileHandler {
  constructor(
    private readonly users: UserRepository,
    private readonly audit: AccountsAudit,
  ) {}

  async execute({ actor, email }: UpdateProfileCommand): Promise<PublicUser> {
    await assertEmailIsFree(this.users, email, actor.user.id);
    const user = await findUser(this.users, actor.user.id);
    user.changeEmail(email);
    await this.users.save(user);
    await this.audit.record(actor, {
      action: "auth.update_profile",
      metadata: { newEmail: email },
    });
    return user.toPublic();
  }
}
