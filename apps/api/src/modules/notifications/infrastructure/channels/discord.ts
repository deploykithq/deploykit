import { postJsonToUser } from "./post-json";
import { colorOf, detailsOf, emojiOf } from "./notification";

import type { Sender } from "./notification";

/** `applicationName` → `Application Name`. */
const spaced = (name: string): string =>
  name.replace(/([A-Z])/g, " $1").replace(/^./, (first) => first.toUpperCase());

export const sendDiscord: Sender = ({ webhookUrl }, notification) =>
  postJsonToUser("Discord", webhookUrl!, {
    username: "DeployKit",
    embeds: [
      {
        title: `${emojiOf(notification.event)} ${notification.title}`,
        description: notification.message,
        color: colorOf(notification.event),
        fields: detailsOf(notification)
          .slice(0, 10)
          .map(([name, value]) => ({ name: spaced(name), value, inline: value.length < 30 })),
        timestamp: new Date().toISOString(),
        footer: { text: "DeployKit" },
      },
    ],
  });
