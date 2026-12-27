/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "../../db/index";
import { sendTestNotification } from "../../services/notifier";
import { createAuditLog } from "../../shared/infrastructure/audit.adapter";
import { projectAccess } from "../projects/infrastructure/persistence/drizzle-project-access";
import { ChannelGuard } from "./application/channel-guard";
import { ManageChannelsHandler } from "./application/commands/manage-channels.handler";
import { ListChannelsHandler } from "./application/queries/list-channels.handler";
import { DrizzleChannelRepository } from "./infrastructure/persistence/drizzle-channel.repository";
import { createNotificationsRouter } from "./infrastructure/trpc/notifications.router";

const channels = new DrizzleChannelRepository(db);
const guard = new ChannelGuard(projectAccess, channels);

export const notificationRouter = createNotificationsRouter({
  guard,
  list: new ListChannelsHandler(guard, channels),
  manage: new ManageChannelsHandler(guard, channels, createAuditLog(db)),
  tester: { send: sendTestNotification },
});
