import { assertSafeUrl } from "../../../../shared/infrastructure/security/ssrf";

const TIMEOUT_MS = 10_000;

/** Throws unless the answer is a good one, with what it says if it is not hidden. */
export const postJson = async (
  service: string,
  url: string,
  body: unknown,
  options: { headers?: Record<string, string>; timeoutMs?: number; hidesAnswer?: boolean } = {},
): Promise<void> => {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...options.headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
  });
  if (res.ok) return;
  const answer = options.hidesAnswer ? "" : `: ${await res.text()}`;
  throw new Error(`${service} HTTP ${res.status}${answer}`);
};

/** For addresses a user wrote, which may never be inside our own network. */
export const postJsonToUser: typeof postJson = async (service, url, body, options) => {
  await assertSafeUrl(url);
  await postJson(service, url, body, options);
};
