import { User } from "../../domain/user.entity";
import { assertEmailIsFree } from "../find-user";

import type { PasswordHasher } from "../../domain/password-hasher";
import type { PublicUser } from "../../domain/user.entity";
import type { UserRepository } from "../../domain/user.repository";
import type { AccountsAudit } from "../accounts-audit";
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
