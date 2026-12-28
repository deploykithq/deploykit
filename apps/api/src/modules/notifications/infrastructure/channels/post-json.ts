import { safeFetch } from "@/shared/infrastructure/security/safe-fetch";

const TIMEOUT_MS = 10_000;

type PostJson = (
  service: string,
  url: string,
  body: unknown,
  options?: { headers?: Record<string, string>; timeoutMs?: number; hidesAnswer?: boolean },
) => Promise<void>;

/** Throws unless the answer is a good one, with what it says if it is not hidden. */
const postWith =
  (send: typeof safeFetch): PostJson =>
  async (service, url, body, options = {}) => {
    const res = await send(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...options.headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
    });
    // What it says is of no use then, and unread it would keep the connection.
    if (res.ok || options.hidesAnswer) await res.body?.cancel();
    if (res.ok) return;
    const answer = options.hidesAnswer ? "" : `: ${await res.text()}`;
    throw new Error(`${service} HTTP ${res.status}${answer}`);
  };

export const postJson = postWith((url, request) => fetch(url, request));

/** For addresses a user wrote, which may never be inside our own network. */
export const postJsonToUser = postWith(safeFetch);
