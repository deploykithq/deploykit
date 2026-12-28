import { DomainError } from "@/shared/domain/errors";

import type { ApiTokenRepository } from "@/modules/accounts/domain/api-token.repository";
import type { AccountsAudit } from "@/modules/accounts/application/accounts-audit";
import type { RevokeApiTokenCommand } from "./revoke-api-token.command";

export class RevokeApiTokenHandler {
  constructor(
    private readonly tokens: ApiTokenRepository,
    private readonly audit: AccountsAudit,
  ) {}

  async execute({ actor, tokenId }: RevokeApiTokenCommand): Promise<void> {
    const token = await this.tokens.delete(actor.user.id, tokenId);
    if (!token) throw new DomainError("NOT_FOUND", "API token not found");
    await this.audit.record(actor, {
      action: "api_token.revoke",
      resourceType: "api_token",
      resourceId: token.id,
      resourceName: token.name,
    });
  }
}
