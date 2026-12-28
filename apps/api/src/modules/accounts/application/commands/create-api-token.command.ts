import type { Actor } from "@/shared/application/actor";
import type { TokenScope } from "@/modules/accounts/domain/api-token";

export class CreateApiTokenCommand {
  constructor(
    public readonly actor: Actor,
    public readonly input: { name: string; scope: TokenScope; expiresInDays: number | null },
  ) {}
}
