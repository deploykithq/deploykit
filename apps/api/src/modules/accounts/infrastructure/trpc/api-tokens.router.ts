import { createApiTokenSchema } from "@deploykit/shared";

import { router, sessionProcedure } from "../../../../trpc";
import { CreateApiTokenCommand } from "../../application/commands/create-api-token.command";
import { RevokeApiTokenCommand } from "../../application/commands/revoke-api-token.command";
import { toPublicToken } from "../../domain/api-token";
import { byIdDto } from "./dto/id.dto";

import type { CreateApiTokenHandler } from "../../application/commands/create-api-token.handler";
import type { RevokeApiTokenHandler } from "../../application/commands/revoke-api-token.handler";
import type { ApiTokenRepository } from "../../domain/api-token.repository";

interface ApiTokenHandlersI {
  tokens: ApiTokenRepository;
  create: CreateApiTokenHandler;
  revoke: RevokeApiTokenHandler;
}

/** All of it takes a session, so that a leaked token cannot make itself others. */
export const createApiTokensRouter = (handlers: ApiTokenHandlersI) =>
  router({
    list: sessionProcedure.query(async ({ ctx }) =>
      (await handlers.tokens.listOf(ctx.user.id)).map(toPublicToken),
    ),

    create: sessionProcedure
      .input(createApiTokenSchema)
      .mutation(({ ctx, input }) => handlers.create.execute(new CreateApiTokenCommand(ctx, input))),

    revoke: sessionProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.revoke.execute(new RevokeApiTokenCommand(ctx, input.id));
      return { success: true };
    }),
  });
