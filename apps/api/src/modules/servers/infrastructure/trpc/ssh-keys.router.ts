import { createSshKeySchema, generateSshKeySchema, updateSshKeySchema } from "@deploykit/shared";

import { adminProcedure, router } from "@/trpc";
import { CreateSshKeyCommand } from "@/modules/servers/application/commands/create-ssh-key.command";
import { DeleteSshKeyCommand } from "@/modules/servers/application/commands/delete-ssh-key.command";
import { UpdateSshKeyCommand } from "@/modules/servers/application/commands/update-ssh-key.command";
import { byIdDto } from "@/modules/servers/infrastructure/trpc/dto/id.dto";

import type { CreateSshKeyHandler } from "@/modules/servers/application/commands/create-ssh-key.handler";
import type { DeleteSshKeyHandler } from "@/modules/servers/application/commands/delete-ssh-key.handler";
import type { UpdateSshKeyHandler } from "@/modules/servers/application/commands/update-ssh-key.handler";
import type { GetSshKeyHandler } from "@/modules/servers/application/queries/get-ssh-key.handler";
import type { ServerReadModel } from "@/modules/servers/application/queries/server.read-model";
import type { KeyMaker } from "@/modules/servers/domain/key-maker";
import type { PublicSshKey } from "@/modules/servers/domain/ssh-key.entity";

interface SshKeyHandlersI<TKey> {
  /** Without rules of their own, so they are called directly. */
  views: ServerReadModel<unknown, unknown, TKey>;
  maker: KeyMaker;
  byId: GetSshKeyHandler<TKey>;
  create: CreateSshKeyHandler;
  update: UpdateSshKeyHandler;
  delete: DeleteSshKeyHandler;
}

type ServerRefT = { id: string; name: string };

/** The shape of a listed key. Clients read which servers use it from the list. */
const withoutServers = (key: PublicSshKey) => ({ ...key, servers: [] as ServerRefT[] });

/** A key opens whole machines, so all of this is for admins. */
export const createSshKeysRouter = <TKey>(handlers: SshKeyHandlersI<TKey>) =>
  router({
    list: adminProcedure.query(() => handlers.views.listKeys()),

    byId: adminProcedure.input(byIdDto).query(({ input }) => handlers.byId.execute(input.id)),

    /** Stores nothing: the client sends the key back to `create`. */
    generate: adminProcedure
      .input(generateSshKeySchema)
      .mutation(({ ctx, input }) =>
        handlers.maker.generate(input.type, input.comment?.trim() || ctx.user.email),
      ),

    create: adminProcedure
      .input(createSshKeySchema)
      .mutation(async ({ ctx, input }) =>
        withoutServers(
          await handlers.create.execute(
            new CreateSshKeyCommand(ctx, input.name, input.privateKey, input.description),
          ),
        ),
      ),

    update: adminProcedure
      .input(updateSshKeySchema)
      .mutation(async ({ ctx, input: { id, ...changes } }) =>
        withoutServers(await handlers.update.execute(new UpdateSshKeyCommand(ctx, id, changes))),
      ),

    delete: adminProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.delete.execute(new DeleteSshKeyCommand(ctx, input.id));
      return { success: true };
    }),
  });
