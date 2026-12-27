import { postJson } from "./post-json";
import { detailsOf, emojiOf, escapeHtml } from "./notification";

import type { Notification, Sender } from "./notification";

const row = ([name, value]: [string, string]): string =>
  `<tr><td style="padding:4px 12px 4px 0;font-weight:bold;color:#666;">${escapeHtml(name)}</td>` +
  `<td style="padding:4px 0;">${escapeHtml(value)}</td></tr>`;

const pageOf = (notification: Notification): string => {
  const { event, title, message, meta } = notification;
  const heading = `<h2>${emojiOf(event)} ${escapeHtml(title)}</h2><p>${escapeHtml(message)}</p>`;
  const rows = detailsOf(notification).map(row).join("");
  const table = meta
    ? `<table style="border-collapse:collapse;margin-top:16px;">${rows}</table>`
    : "";
  return (
    `${heading}${table}<hr style="margin-top:24px;border:none;border-top:1px solid #eee;">` +
    `<p style="color:#999;font-size:12px;">Sent by DeployKit</p>`
  );
};

/** Through Resend. */
export const sendEmail: Sender = async ({ to, resendApiKey, from }, notification) => {
  if (!to || !resendApiKey) throw new Error("Email: to and resendApiKey required");
  await postJson(
    "Resend",
    "https://api.resend.com/emails",
    {
      from: from || "DeployKit <notifications@deploykit.es>",
      to: to
        .split(",")
        .map((address) => address.trim())
        .filter(Boolean),
      subject: `[DeployKit] ${notification.title}`,
      html: pageOf(notification),
    },
    { headers: { Authorization: `Bearer ${resendApiKey}` }, timeoutMs: 15_000 },
  );
};
