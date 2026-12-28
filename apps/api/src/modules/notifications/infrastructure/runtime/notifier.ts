import { and, eq, isNull, or } from "drizzle-orm";

import { db } from "@/db/index";
import { notificationChannels } from "@/db/schema/index";
import { emitToViewers } from "@/shared/infrastructure/realtime/socket";
import { sendTo } from "@/modules/notifications/infrastructure/channels/index";

import type { NotificationEvent } from "@/db/schema/index";
import type { Notification } from "@/modules/notifications/infrastructure/channels/notification";

export interface ProjectNotification extends Notification {
  event: NotificationEvent;
}

export interface FiredAlert {
  ruleId: string;
  eventId: string;
  serviceId: string;
  serviceName: string;
  serviceType: string;
  metric: string;
  value: number;
  threshold: number;
  operator: string;
  message: string;
}

/** To the project's channels and the instance's that want this event. Never fails. */
export const fireNotification = async (notification: ProjectNotification): Promise<void> => {
  try {
    const { projectId, event } = notification;
    const channels = await db.query.notificationChannels.findMany({
      where: and(
        eq(notificationChannels.enabled, true),
        or(eq(notificationChannels.projectId, projectId), isNull(notificationChannels.projectId)),
      ),
    });
    await Promise.all(
      channels
        .filter(({ events }) => (events as string[]).includes(event))
        .map(({ type, name, config }) =>
          sendTo(type, config as Record<string, string>, notification).catch((err) =>
            console.error(`[notifier] Failed → ${type} "${name}": ${err}`),
          ),
        ),
    );
  } catch (err) {
    console.error("[notifier] Error dispatching notifications:", err);
  }
};

/** To those connected who may see the service, and to where the rule itself says. */
export const notify = async (
  channel: string,
  config: Record<string, string> | null | undefined,
  alert: FiredAlert,
): Promise<void> => {
  await emitToViewers(alert.serviceId, "alert:fired", alert);

  const url = config?.url;
  if (!url) return;
  const { message, serviceName } = alert;
  const base = { event: "alert.fired", projectId: "", message };
  if (channel === "slack") {
    await sendTo("slack", { webhookUrl: url }, { ...base, title: message }).catch(() => {});
  }
  if (channel === "webhook") {
    const title = `Alert: ${serviceName}`;
    await sendTo("webhook", { url }, { ...base, title, meta: { ...alert } }).catch(() => {});
  }
};

export const sendTestNotification = async (
  type: string,
  config: Record<string, string>,
): Promise<{ success: boolean; error?: string }> => {
  try {
    await sendTo(type, config, {
      event: "deploy.success",
      projectId: "test",
      title: "Test Notification",
      message: "This is a test from DeployKit. If you see this, the channel works!",
      meta: { applicationName: "test-app", branch: "main", commitHash: "abc1234" },
    });
    return { success: true };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
};
