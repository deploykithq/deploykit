import { createServer } from "node:http";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { sendTo } from "@/modules/notifications/infrastructure/channels/index";
import { fetchText } from "@/shared/infrastructure/registry/registry-cache";

import type { AddressInfo } from "node:net";
import type { IncomingMessage, Server } from "node:http";

/**
 * A public address may answer with a redirect to one of ours, which nobody
 * checked. With a real server and the real `fetch`: `*.test` are public names
 * that lead to it, and `127.0.0.1` is the inside, which nothing may reach.
 */

vi.mock("@/shared/infrastructure/redis/redis", () => ({ redis: {} }));
vi.mock("dns/promises", () => ({
  lookup: async (host: string) => [
    { address: host === "inside.test" ? "10.0.0.5" : "93.184.216.34" },
  ],
}));

interface Seen {
  host: string;
  path: string;
  method: string;
  signature?: string;
  body: string;
}

let server: Server;
let port: number;
let seen: Seen[];
/** What each path answers with: a status and where to. */
let redirects: Record<string, [status: number, to: string]>;

const bodyOf = async (req: IncomingMessage): Promise<string> => {
  let body = "";
  for await (const chunk of req) body += chunk;
  return body;
};

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const path = req.url!;
    seen.push({
      host: String(req.headers["x-name"] ?? "127.0.0.1"),
      path,
      method: req.method!,
      signature: req.headers["x-deploykit-signature"] as string | undefined,
      body: await bodyOf(req),
    });
    const [status, to] = redirects[path] ?? [200];
    res.writeHead(status, to ? { location: to } : {}).end("secret");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => void server.close());

beforeEach(() => {
  seen = [];
  redirects = {};
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", (address: string, init: RequestInit) => {
    const url = new URL(address);
    const headers = new Headers(init.headers);
    if (url.hostname.endsWith(".test")) {
      headers.set("x-name", url.hostname);
      url.host = `127.0.0.1:${port}`;
      url.protocol = "http:";
    }
    return real(url, { ...init, headers });
  });
});
afterEach(() => vi.unstubAllGlobals());

const notification = { event: "deploy.failed", projectId: "p", title: "t", message: "m" };
const webhook = (url: string) => sendTo("webhook", { url, secret: "s" }, notification);

const CALLS: [string, (url: string) => Promise<unknown>][] = [
  ["a webhook", webhook],
  ["Discord", (webhookUrl) => sendTo("discord", { webhookUrl }, notification)],
  ["Slack", (webhookUrl) => sendTo("slack", { webhookUrl }, notification)],
  ["the registry", fetchText],
];

describe.each(CALLS)("%s that redirects", (_, call) => {
  it.each([301, 302, 303, 307, 308])("cannot lead inside with a %i", async (status) => {
    redirects["/start"] = [status, `http://127.0.0.1:${port}/inside`];
    await expect(call("https://hook.test/start")).rejects.toThrow("non-public address");
    expect(seen.map(({ path }) => path)).toEqual(["/start"]);
  });

  it.each(["http://inside.test/", "http://localhost/", "http://[::1]/", "file:///etc/passwd"])(
    "nor to %s, not even after a good one",
    async (to) => {
      redirects["/start"] = [307, "https://other.test/next"];
      redirects["/next"] = [307, to];
      await expect(call("https://hook.test/start")).rejects.toThrow();
      expect(seen.map(({ path }) => path)).toEqual(["/start", "/next"]);
    },
  );

  it("is followed to another public address", async () => {
    redirects["/start"] = [308, "https://other.test/next"];
    redirects["/next"] = [307, "/last?x=1"];
    await call("https://hook.test/start");
    expect(seen.map(({ host, path }) => host + path)).toEqual([
      "hook.test/start",
      "other.test/next",
      "other.test/last?x=1",
    ]);
  });

  it("is not followed forever", async () => {
    redirects["/start"] = [307, "/start"];
    await expect(call("https://hook.test/start")).rejects.toThrow("Too many redirects");
    expect(seen.length).toBeLessThan(10);
  });
});

describe("a webhook that moved", () => {
  it.each([307, 308])("gets the same signed body after a %i", async (status) => {
    redirects["/start"] = [status, "/next"];
    await webhook("https://hook.test/start");
    const [first, second] = seen;
    expect(second).toEqual({ ...first, path: "/next" });
    expect(second).toMatchObject({ method: "POST", signature: expect.stringMatching(/^sha256=/) });
  });

  it.each([301, 302, 303])("is asked with GET after a %i, as fetch does", async (status) => {
    redirects["/start"] = [status, "/next"];
    await webhook("https://hook.test/start");
    expect(seen[1]).toMatchObject({ method: "GET", body: "", path: "/next" });
  });
});
