import { createHmac } from "crypto";

import { postJsonToUser } from "./post-json";

import type { Sender } from "./notification";

/** Signed if it has a secret, over the very bytes that are sent. */
export const sendWebhook: Sender = (
  { url, secret },
  { event, title, message, projectId, meta },
) => {
  const body = JSON.stringify({
    source: "deploykit",
    event,
    timestamp: new Date().toISOString(),
    data: { title, message, projectId, ...meta },
  });
  const sign = (key: string) => createHmac("sha256", key).update(body).digest("hex");
  const headers = secret ? { "X-DeployKit-Signature": `sha256=${sign(secret)}` } : undefined;
  return postJsonToUser("Webhook", url!, body, { headers, hidesAnswer: true });
};
