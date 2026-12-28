import type { Actor } from "@/shared/application/actor";
import type { Role } from "@/modules/accounts/domain/user.entity";

export class ChangeRoleCommand {
  constructor(
    public readonly actor: Actor,
    public readonly userId: string,
    public readonly role: Role,
  ) {}
}
