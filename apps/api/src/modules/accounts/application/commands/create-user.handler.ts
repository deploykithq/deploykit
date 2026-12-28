import { User } from "@/modules/accounts/domain/user.entity";
import { assertEmailIsFree } from "@/modules/accounts/application/find-user";

import type { PasswordHasher } from "@/modules/accounts/domain/password-hasher";
import type { PublicUser } from "@/modules/accounts/domain/user.entity";
import type { UserRepository } from "@/modules/accounts/domain/user.repository";
import type { AccountsAudit } from "@/modules/accounts/application/accounts-audit";
import type { CreateUserCommand } from "./create-user.command";

export class CreateUserHandler {
  constructor(
    private readonly users: UserRepository,
    private readonly passwords: PasswordHasher,
    private readonly audit: AccountsAudit,
  ) {}

  async execute({ actor, email, password, role }: CreateUserCommand): Promise<PublicUser> {
    await assertEmailIsFree(this.users, email);
    const user = User.create({ email, password: await this.passwords.hash(password), role });
    await this.users.save(user);
    await this.audit.record(actor, {
      action: "user.create",
      resourceType: "user",
      resourceId: user.id,
      resourceName: user.email,
      metadata: { role },
    });
    return user.toPublic();
  }
}
