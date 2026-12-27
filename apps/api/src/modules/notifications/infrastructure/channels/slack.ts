import { postJsonToUser } from "./post-json";
import { detailsOf } from "./notification";

import type { Sender } from "./notification";

const markdown = (text: string) => ({ type: "mrkdwn", text });

export const sendSlack: Sender = ({ webhookUrl }, notification) => {
  const { title, message, meta } = notification;
  const emoji = meta?.error ? ":x:" : ":white_check_mark:";
  const details = detailsOf(notification)
    .slice(0, 8)
    .map(([name, value]) => markdown(`*${name}:* ${value}`));
  const blocks = [
    { type: "section", text: markdown(`${emoji} *${title}*\n${message}`) },
    ...(details.length > 0 ? [{ type: "context", elements: details }] : []),
  ];
  return postJsonToUser("Slack", webhookUrl!, { blocks }, { hidesAnswer: true });
};
