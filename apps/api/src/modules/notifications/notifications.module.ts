/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import { sendTestNotification } from "@/modules/notifications/infrastructure/runtime/notifier";
import { createAuditLog } from "@/shared/infrastructure/audit/audit.adapter";
import { projectAccess } from "@/modules/projects/projects.api";
import { ChannelGuard } from "@/modules/notifications/application/channel-guard";
import { ManageChannelsHandler } from "@/modules/notifications/application/commands/manage-channels.handler";
import { ListChannelsHandler } from "@/modules/notifications/application/queries/list-channels.handler";
import { DrizzleChannelRepository } from "@/modules/notifications/infrastructure/persistence/drizzle-channel.repository";
import { createNotificationsRouter } from "@/modules/notifications/infrastructure/trpc/notifications.router";

const channels = new DrizzleChannelRepository(db);
const guard = new ChannelGuard(projectAccess, channels);

export const notificationRouter = createNotificationsRouter({
  guard,
  list: new ListChannelsHandler(guard, channels),
  manage: new ManageChannelsHandler(guard, channels, createAuditLog(db)),
  tester: { send: sendTestNotification },
});
