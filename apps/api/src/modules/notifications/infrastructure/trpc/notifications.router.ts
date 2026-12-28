import { operatorProcedure, protectedProcedure, router } from "@/trpc";
import {
  byIdDto,
  createChannelDto,
  EVENT_OPTIONS,
  listChannelsDto,
  testChannelDto,
  updateChannelDto,
} from "@/modules/notifications/infrastructure/trpc/dto/channel.dto";

import type { ChannelGuard } from "@/modules/notifications/application/channel-guard";
import type { ManageChannelsHandler } from "@/modules/notifications/application/commands/manage-channels.handler";
import type { ListChannelsHandler } from "@/modules/notifications/application/queries/list-channels.handler";
import type { ChannelTester } from "@/modules/notifications/domain/channel-tester";

interface NotificationHandlersI {
  guard: ChannelGuard;
  list: ListChannelsHandler;
  manage: ManageChannelsHandler;
  tester: ChannelTester;
}

export const createNotificationsRouter = (handlers: NotificationHandlersI) =>
  router({
    list: protectedProcedure
      .input(listChannelsDto)
      .query(({ ctx, input }) => handlers.list.execute(ctx, input.projectId ?? null)),

    byId: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) => handlers.guard.find(ctx, input.id)),

    create: operatorProcedure
      .input(createChannelDto)
      .mutation(({ ctx, input }) =>
        handlers.manage.create(ctx, { ...input, projectId: input.projectId ?? null }),
      ),

    update: operatorProcedure
      .input(updateChannelDto)
      .mutation(({ ctx, input: { id, ...changes } }) => handlers.manage.update(ctx, id, changes)),

    delete: operatorProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.manage.delete(ctx, input.id);
      return { success: true };
    }),

    toggle: operatorProcedure
      .input(byIdDto)
      .mutation(({ ctx, input }) => handlers.manage.toggle(ctx, input.id)),

    test: operatorProcedure
      .input(testChannelDto)
      .mutation(({ input }) => handlers.tester.send(input.type, input.config)),

    availableEvents: protectedProcedure.query(() => EVENT_OPTIONS),
  });
