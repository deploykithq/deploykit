import { postJson } from "./post-json";
import { detailsOf, emojiOf, escapeHtml } from "./notification";

import type { Sender } from "./notification";

export const sendTelegram: Sender = ({ botToken, chatId }, notification) => {
  const { event, title, message } = notification;
  const details = detailsOf(notification)
    .slice(0, 8)
    .map(([name, value]) => `<b>${escapeHtml(name)}:</b> ${escapeHtml(value)}`);
  const parts = [`${emojiOf(event)} <b>${escapeHtml(title)}</b>`, escapeHtml(message)];
  if (details.length > 0) parts.push(details.join("\n"));
  return postJson("Telegram", `https://api.telegram.org/bot${botToken}/sendMessage`, {
    chat_id: chatId,
    text: parts.join("\n\n"),
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });
};
