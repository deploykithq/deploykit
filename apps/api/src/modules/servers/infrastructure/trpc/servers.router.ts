import { createServerSchema } from "@deploykit/shared";

import { adminProcedure, operatorProcedure, protectedProcedure, router } from "../../../../trpc";
import { CreateLocalServerCommand } from "../../application/commands/create-local-server.command";
import { CreateServerCommand } from "../../application/commands/create-server.command";
import { DeleteServerCommand } from "../../application/commands/delete-server.command";
import { UpdateServerCommand } from "../../application/commands/update-server.command";
import { byIdDto } from "./dto/id.dto";
import { pruneAllImagesDto, pruneImagesDto } from "./dto/prune-images.dto";
import { updateServerDto } from "./dto/update-server.dto";

import type { CheckServerHealthHandler } from "../../application/commands/check-server-health.handler";
import type { CreateLocalServerHandler } from "../../application/commands/create-local-server.handler";
import type { CreateServerHandler } from "../../application/commands/create-server.handler";
import type { DeleteServerHandler } from "../../application/commands/delete-server.handler";
import type { InstallDockerHandler } from "../../application/commands/install-docker.handler";
import type { TestConnectionHandler } from "../../application/commands/test-connection.handler";
import type { UpdateServerHandler } from "../../application/commands/update-server.handler";
import type { GetServerHandler } from "../../application/queries/get-server.handler";
import type { ServerReadModel } from "../../application/queries/server.read-model";
import type { ImageCleaner } from "../../domain/image-cleaner";

interface ServerHandlersI<TSummary, TDetail, TCleanup> {
  /** Without rules of their own, so they are called directly. */
  views: ServerReadModel<TSummary, unknown, unknown>;
  images: ImageCleaner<TCleanup>;
  byId: GetServerHandler<TDetail>;
  create: CreateServerHandler;
  createLocal: CreateLocalServerHandler;
  update: UpdateServerHandler;
  delete: DeleteServerHandler;
  testConnection: TestConnectionHandler;
  healthCheck: CheckServerHealthHandler;
  installDocker: InstallDockerHandler;
}

/** Servers belong to the instance, not to a project: the global role decides. */
export const createServersRouter = <TSummary, TDetail, TCleanup>(
  handlers: ServerHandlersI<TSummary, TDetail, TCleanup>,
) =>
  router({
    list: protectedProcedure.query(() => handlers.views.list()),

    byId: protectedProcedure.input(byIdDto).query(({ input }) => handlers.byId.execute(input.id)),

    create: adminProcedure
      .input(createServerSchema)
      .mutation(({ ctx, input }) => handlers.create.execute(new CreateServerCommand(ctx, input))),

    createLocal: adminProcedure.mutation(({ ctx }) =>
      handlers.createLocal.execute(new CreateLocalServerCommand(ctx)),
    ),

    update: adminProcedure
      .input(updateServerDto)
      .mutation(({ ctx, input: { id, ...changes } }) =>
        handlers.update.execute(new UpdateServerCommand(ctx, id, changes)),
      ),

    delete: adminProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.delete.execute(new DeleteServerCommand(ctx, input.id));
      return { success: true };
    }),

    testConnection: operatorProcedure
      .input(byIdDto)
      .mutation(({ input }) => handlers.testConnection.execute(input.id)),

    healthCheck: operatorProcedure
      .input(byIdDto)
      .mutation(({ input }) => handlers.healthCheck.execute(input.id)),

    installDocker: adminProcedure
      .input(byIdDto)
      .mutation(({ input }) => handlers.installDocker.execute(input.id)),

    pruneImages: adminProcedure
      .input(pruneImagesDto)
      .mutation(({ input: { serverId, ...options } }) => handlers.images.clean(serverId, options)),

    pruneImagesAll: adminProcedure
      .input(pruneAllImagesDto)
      .mutation(({ input }) => handlers.images.cleanAll(input)),
  });
