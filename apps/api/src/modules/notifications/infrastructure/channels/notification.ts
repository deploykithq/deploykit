/** What is told, whatever the channel. */
export interface Notification {
  event: string;
  projectId: string;
  title: string;
  message: string;
  meta?: Record<string, unknown>;
}

/** Sends to one kind of channel. Throws if it could not. */
export type Sender = (config: Record<string, string>, notification: Notification) => Promise<void>;

export const colorOf = (event: string): number => {
  if (event.includes("success") || event.includes("completed")) return 0x2ea043;
  if (event.includes("failed") || event.includes("error")) return 0xda3633;
  if (event.includes("stopped")) return 0xd29922;
  return 0x58a6ff;
};

export const emojiOf = (event: string): string => {
  if (event.includes("success") || event.includes("completed")) return "✅";
  if (event.includes("failed") || event.includes("error")) return "❌";
  if (event.includes("stopped")) return "⚠️";
  if (event.includes("alert")) return "🔔";
  return "📋";
};

/** The details that have a value, as text. */
export const detailsOf = ({ meta }: Notification): [name: string, value: string][] =>
  Object.entries(meta ?? {})
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([name, value]) => [name, String(value)]);

export const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
