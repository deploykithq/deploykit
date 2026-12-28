import type { Actor } from "@/shared/application/actor";
import type { Role } from "@/modules/accounts/domain/user.entity";

export class CreateUserCommand {
  constructor(
    public readonly actor: Actor,
    public readonly email: string,
    public readonly password: string,
    public readonly role: Role,
  ) {}
}
