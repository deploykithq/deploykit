import { assertEmailIsFree, findUser } from "../find-user";

import type { PublicUser } from "../../domain/user.entity";
import type { UserRepository } from "../../domain/user.repository";
import type { AccountsAudit } from "../accounts-audit";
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
