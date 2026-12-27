import { assertSafeUrl } from "./ssrf";

const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/** These keep the method and the body; the others go on as a GET. */
const SAME_REQUEST = new Set([307, 308]);

interface SafeRequest {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  signal: AbortSignal;
}

const asGet = ({ headers, signal }: SafeRequest): SafeRequest => ({
  headers: Object.fromEntries(
    Object.entries(headers ?? {}).filter(([name]) => name.toLowerCase() !== "content-type"),
  ),
  signal,
});

/**
 * `fetch` for an address that somebody else wrote, which may never be inside
 * our own network. It follows redirects itself, as `fetch` would, because each
 * of them has to be checked too: a public address can answer with one of ours.
 */
export const safeFetch = async (address: string, request: SafeRequest): Promise<Response> => {
  let url = address;
  let current = request;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    await assertSafeUrl(url);
    const response = await fetch(url, { ...current, redirect: "manual" });
    const location = response.headers.get("location");
    if (!REDIRECTS.has(response.status) || !location) return response;

    // Otherwise the connection stays open.
    await response.body?.cancel();
    url = new URL(location, url).href;
    if (!SAME_REQUEST.has(response.status)) current = asGet(current);
  }
  throw new Error("Too many redirects");
};
