import { createServerSchema } from "@deploykit/shared";

import { adminProcedure, operatorProcedure, protectedProcedure, router } from "@/trpc";
import { CreateLocalServerCommand } from "@/modules/servers/application/commands/create-local-server.command";
import { CreateServerCommand } from "@/modules/servers/application/commands/create-server.command";
import { DeleteServerCommand } from "@/modules/servers/application/commands/delete-server.command";
import { UpdateServerCommand } from "@/modules/servers/application/commands/update-server.command";
import { byIdDto } from "@/modules/servers/infrastructure/trpc/dto/id.dto";
import {
  pruneAllImagesDto,
  pruneImagesDto,
} from "@/modules/servers/infrastructure/trpc/dto/prune-images.dto";
import { updateServerDto } from "@/modules/servers/infrastructure/trpc/dto/update-server.dto";

import type { CheckServerHealthHandler } from "@/modules/servers/application/commands/check-server-health.handler";
import type { CreateLocalServerHandler } from "@/modules/servers/application/commands/create-local-server.handler";
import type { CreateServerHandler } from "@/modules/servers/application/commands/create-server.handler";
import type { DeleteServerHandler } from "@/modules/servers/application/commands/delete-server.handler";
import type { InstallDockerHandler } from "@/modules/servers/application/commands/install-docker.handler";
import type { TestConnectionHandler } from "@/modules/servers/application/commands/test-connection.handler";
import type { UpdateServerHandler } from "@/modules/servers/application/commands/update-server.handler";
import type { GetServerHandler } from "@/modules/servers/application/queries/get-server.handler";
import type { ListServersHandler } from "@/modules/servers/application/queries/list-servers.handler";
import type { ImageCleaner } from "@/modules/servers/domain/image-cleaner";

interface ServerHandlersI<TSummary, TDetail, TCleanup> {
  list: ListServersHandler<TSummary>;
  /** Without rules of its own, so it is called directly. */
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
    list: protectedProcedure.query(({ ctx }) => handlers.list.execute(ctx)),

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
