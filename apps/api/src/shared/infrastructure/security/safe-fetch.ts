import * as http from "http";
import * as https from "https";
import { Readable } from "stream";

import { assertPublicUrl, lookupPublic } from "./ssrf";

const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/** These keep the method and the body; the others go on as a GET. */
const SAME_REQUEST = new Set([307, 308]);
/** They have none, and `Response` insists. */
const WITHOUT_BODY = new Set([204, 205, 304]);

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

const responseOf = (message: http.IncomingMessage): Response => {
  const status = message.statusCode!;
  const headers = new Headers();
  for (const [name, values] of Object.entries(message.headersDistinct)) {
    for (const value of values ?? []) headers.append(name, value);
  }
  if (WITHOUT_BODY.has(status)) {
    message.resume();
    return new Response(null, { status, headers });
  }
  return new Response(Readable.toWeb(message) as ReadableStream, { status, headers });
};

/**
 * One request, without following redirects. Not with `fetch`, which has no way
 * of saying where to connect: here the connection checks the address it is
 * about to use. `agent: false`, not to go over a connection made without that.
 */
const requestOnce = (
  url: URL,
  { method = "GET", headers, body, signal }: SafeRequest,
): Promise<Response> =>
  new Promise((resolve, reject) => {
    const { request } = url.protocol === "https:" ? https : http;
    const sent = request(url, {
      method,
      signal,
      agent: false,
      lookup: lookupPublic,
      // As `fetch` does: some services refuse a request without an agent.
      headers: { accept: "*/*", "user-agent": "node", ...headers },
    });
    sent.on("error", reject);
    sent.on("response", (message) => {
      try {
        resolve(responseOf(message));
      } catch (err) {
        message.destroy();
        reject(err);
      }
    });
    sent.end(body);
  });

/**
 * `fetch` for an address that somebody else wrote, which may never be inside
 * our own network. It follows redirects as `fetch` would, and checks each: a
 * public address can answer with one of ours. Cancel the body if nobody reads
 * it, or the connection stays open until `signal`.
 */
export const safeFetch = async (address: string, request: SafeRequest): Promise<Response> => {
  let url = assertPublicUrl(address);
  let current = request;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const response = await requestOnce(url, current);
    const location = response.headers.get("location");
    if (!REDIRECTS.has(response.status) || !location) return response;

    await response.body?.cancel();
    url = assertPublicUrl(new URL(location, url).href);
    if (!SAME_REQUEST.has(response.status)) current = asGet(current);
  }
  throw new Error("Too many redirects");
};
