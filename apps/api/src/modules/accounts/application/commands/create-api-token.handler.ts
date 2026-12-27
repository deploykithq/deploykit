import {
  assertRoomForToken,
  createApiToken,
  toPublicToken,
} from "@/modules/accounts/domain/api-token";

import type { PublicApiToken } from "@/modules/accounts/domain/api-token";
import type { ApiTokenRepository } from "@/modules/accounts/domain/api-token.repository";
import type { TokenMaker } from "@/modules/accounts/domain/token-maker";
import type { AccountsAudit } from "@/modules/accounts/application/accounts-audit";
import type { CreateApiTokenCommand } from "./create-api-token.command";

/** The answer is the only time the token itself leaves the server. */
export class CreateApiTokenHandler {
  constructor(
    private readonly tokens: ApiTokenRepository,
    private readonly maker: TokenMaker,
    private readonly audit: AccountsAudit,
  ) {}

  async execute({
    actor,
    input,
  }: CreateApiTokenCommand): Promise<PublicApiToken & { token: string }> {
    assertRoomForToken(await this.tokens.countOf(actor.user.id));
    const secret = this.maker.make();
    const token = createApiToken(actor.user.id, secret, input);
    await this.tokens.add(token);
    await this.audit.record(actor, {
      action: "api_token.create",
      resourceType: "api_token",
      resourceId: token.id,
      resourceName: token.name,
      metadata: { scope: token.scope, expiresAt: token.expiresAt },
    });
    return { ...toPublicToken(token), token: secret.value };
  }
}
