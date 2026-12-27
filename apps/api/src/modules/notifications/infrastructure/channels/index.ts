import { sendDiscord } from "./discord";
import { sendEmail } from "./email";
import { sendSlack } from "./slack";
import { sendTelegram } from "./telegram";
import { sendWebhook } from "./webhook";

import type { Notification, Sender } from "./notification";

/** A new kind of channel is a file like these and a line here. */
const SENDERS: Record<string, Sender> = {
  discord: sendDiscord,
  slack: sendSlack,
  telegram: sendTelegram,
  email: sendEmail,
  webhook: sendWebhook,
};

export const sendTo = async (
  type: string,
  config: Record<string, string>,
  notification: Notification,
): Promise<void> => {
  const send = Object.hasOwn(SENDERS, type) ? SENDERS[type] : undefined;
  if (!send) return console.warn(`[notifier] Unknown channel type: ${type}`);
  await send(config, notification);
};
