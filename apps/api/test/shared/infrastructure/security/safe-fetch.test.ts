import dns from "node:dns";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { Socket } from "node:net";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { sendTo } from "@/modules/notifications/infrastructure/channels/index";
import { fetchText } from "@/shared/infrastructure/registry/registry-cache";
import { safeFetch } from "@/shared/infrastructure/security/safe-fetch";

import type { AddressInfo, LookupFunction } from "node:net";
import type { IncomingMessage, Server } from "node:http";

/**
 * An address somebody else wrote may not lead inside our network: not by itself,
 * nor by a redirect, nor because its name changes once it has been checked. The
 * connections are real. Only two things are not: what the names mean, and that
 * the public address is this machine's 127.0.0.1. Its 127.0.0.2 is the inside.
 */

vi.mock("@/shared/infrastructure/redis/redis", () => ({ redis: {} }));

const PUBLIC = "93.184.216.34";
const INSIDE = "127.0.0.2";

/** What each name means, one answer after another; the last one stays. */
let names: Record<string, string[]>;
const answersOf = (host: string): string[] | undefined => {
  const answers = names[host];
  return answers && (answers.length > 1 ? answers.shift()! : answers[0]!).split(",");
};
const recordsOf = (host: string) =>
  answersOf(host)?.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));

const real = {
  lookup: dns.lookup,
  promised: dns.promises.lookup,
  connect: Socket.prototype.connect,
};

const fakeLookup = ((host: string, options: { all?: boolean }, done: (...a: any[]) => void) => {
  const records = recordsOf(host);
  if (!records) return done(Object.assign(new Error("not found"), { code: "ENOTFOUND" }));
  if (options.all) return done(null, records);
  done(null, records[0]!.address, records[0]!.family);
}) as unknown as typeof dns.lookup;

/** Takes whoever goes to the public address to this machine. */
const routed =
  (lookup: LookupFunction): LookupFunction =>
  (host, options, done) =>
    lookup(host, options, (err, found, family) => {
      const route = (address: string) => (address === PUBLIC ? "127.0.0.1" : address);
      if (typeof found === "string") return done(err, route(found), family);
      done(
        err,
        found?.map((record) => ({ ...record, address: route(record.address) })),
      );
    });

interface Seen {
  /** Where it was reached. */
  at: string;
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
      at: req.socket.localAddress!,
      host: req.headers.host!.split(":")[0]!,
      path,
      method: req.method!,
      signature: req.headers["x-deploykit-signature"] as string | undefined,
      body: await bodyOf(req),
    });
    const [status, to] = redirects[path] ?? [200];
    if (status === 0) return; // It never answers.
    res.writeHead(status, to ? { location: to } : {}).end("secret");
  });
  await new Promise<void>((done) => server.listen(0, "0.0.0.0", done));
  port = (server.address() as AddressInfo).port;

  dns.lookup = fakeLookup;
  dns.promises.lookup = (async (host: string) => {
    const records = recordsOf(host);
    if (!records) throw new Error("not found");
    return records;
  }) as unknown as typeof dns.promises.lookup;
  syncBuiltinESMExports();
  Socket.prototype.connect = function (this: Socket, ...args: any[]) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (options?.host) options.lookup = routed(options.lookup ?? fakeLookup);
    return (real.connect as any).apply(this, args);
  } as typeof Socket.prototype.connect;
});
afterAll(() => {
  dns.lookup = real.lookup;
  dns.promises.lookup = real.promised;
  syncBuiltinESMExports();
  Socket.prototype.connect = real.connect;
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  seen = [];
  redirects = {};
  names = {
    "hook.test": [PUBLIC],
    "other.test": [PUBLIC],
    "inside.test": [INSIDE],
    "mixed.test": [`${PUBLIC},${INSIDE}`],
    "six.test": ["::ffff:127.0.0.2"],
    // What an attacker's own DNS server can do.
    "changes.test": [PUBLIC, INSIDE],
  };
});
afterEach(() => vi.restoreAllMocks());

const at = (host: string, path = "/start") => `http://${host}:${port}${path}`;
const notification = { event: "deploy.failed", projectId: "p", title: "t", message: "m" };
const webhook = (url: string) => sendTo("webhook", { url, secret: "s" }, notification);

const CALLS: [string, (url: string) => Promise<unknown>][] = [
  ["a webhook", webhook],
  ["Discord", (webhookUrl) => sendTo("discord", { webhookUrl }, notification)],
  ["Slack", (webhookUrl) => sendTo("slack", { webhookUrl }, notification)],
  ["the registry", fetchText],
];

describe.each(CALLS)("%s", (_, call) => {
  it("reaches a public address", async () => {
    await call(at("hook.test"));
    expect(seen).toMatchObject([{ at: "127.0.0.1", host: "hook.test", path: "/start" }]);
  });

  it.each([
    INSIDE,
    "localhost",
    "localhost.",
    "10.0.0.5",
    "2130706434",
    "0x7f.2",
    "169.254.169.254",
    "[::1]",
    "[::]",
    "[::ffff:127.0.0.2]",
    "[::ffff:7f00:2]",
    "[::127.0.0.2]",
    "[64:ff9b::7f00:2]",
    "[2002:7f00:2::]",
    "[fd00::1]",
    "[fe80::1]",
    "[fe90::1]",
    "inside.test",
    "mixed.test",
    "six.test",
  ])("never reaches %s", async (host) => {
    names["localhost."] = [INSIDE];
    await expect(call(at(host))).rejects.toThrow("non-public address");
    expect(seen).toEqual([]);
  });

  it("goes where the name led when it was checked, not where it leads later", async () => {
    await call(at("changes.test")).catch(() => {});
    expect(seen.map((request) => request.at)).toEqual(["127.0.0.1"]);
  });

  it("asks again what a name means for each redirect", async () => {
    redirects["/start"] = [307, at("changes.test", "/next")];
    await expect(call(at("changes.test"))).rejects.toThrow("non-public address");
    expect(seen.map(({ at, path }) => at + path)).toEqual(["127.0.0.1/start"]);
  });

  it.each([301, 302, 303, 307, 308])("is not led inside by a %i", async (status) => {
    redirects["/start"] = [status, at(INSIDE, "/inside")];
    await expect(call(at("hook.test"))).rejects.toThrow("non-public address");
    expect(seen.map(({ path }) => path)).toEqual(["/start"]);
  });

  it.each(["http://inside.test/", "http://[::1]/", "file:///etc/passwd"])(
    "nor to %s after a good one",
    async (to) => {
      redirects["/start"] = [307, at("other.test", "/next")];
      redirects["/next"] = [307, to];
      await expect(call(at("hook.test"))).rejects.toThrow();
      expect(seen.map(({ path }) => path)).toEqual(["/start", "/next"]);
    },
  );

  it("follows a redirect to another public address", async () => {
    redirects["/start"] = [308, at("other.test", "/next")];
    redirects["/next"] = [307, "/last?x=1"];
    await call(at("hook.test"));
    expect(seen.map(({ host, path }) => host + path)).toEqual([
      "hook.test/start",
      "other.test/next",
      "other.test/last?x=1",
    ]);
  });

  it("does not follow them forever", async () => {
    redirects["/start"] = [307, "/start"];
    await expect(call(at("hook.test"))).rejects.toThrow("Too many redirects");
    expect(seen.length).toBeLessThan(10);
  });

  it("says so when the name does not exist", async () => {
    await expect(call(at("nobody.test"))).rejects.toThrow("Could not resolve URL host");
  });
});

describe("the answer", () => {
  it("is read whole, also when it is an error of Discord", async () => {
    expect(await fetchText(at("hook.test"))).toBe("secret");
    redirects["/start"] = [500, ""];
    await expect(CALLS[1]![1](at("hook.test"))).rejects.toThrow("Discord HTTP 500: secret");
    await expect(CALLS[2]![1](at("hook.test"))).rejects.toThrow(/^Slack HTTP 500$/);
  });

  it("may have no body", async () => {
    redirects["/start"] = [204, ""];
    await webhook(at("hook.test"));
    expect(seen).toHaveLength(1);
  });

  it("is not waited for longer than told", async () => {
    redirects["/start"] = [0, ""];
    const slow = safeFetch(at("hook.test"), { signal: AbortSignal.timeout(100) });
    await expect(slow).rejects.toThrow("aborted");
  });

  it("leaves no connection open", async () => {
    await webhook(at("hook.test"));
    await CALLS[2]![1](at("hook.test"));
    const open = () =>
      new Promise<number>((done) => server.getConnections((_, count) => done(count)));
    await vi.waitFor(async () => expect(await open()).toBe(0));
  });
});

describe("a webhook that moved", () => {
  it.each([307, 308])("gets the same signed body after a %i", async (status) => {
    redirects["/start"] = [status, "/next"];
    await webhook(at("hook.test"));
    const [first, second] = seen;
    expect(second).toEqual({ ...first, path: "/next" });
    expect(second).toMatchObject({ method: "POST", signature: expect.stringMatching(/^sha256=/) });
    expect(JSON.parse(second!.body)).toMatchObject({ event: "deploy.failed" });
  });

  it.each([301, 302, 303])("is asked with GET after a %i, as fetch does", async (status) => {
    redirects["/start"] = [status, "/next"];
    await webhook(at("hook.test"));
    expect(seen[1]).toMatchObject({ method: "GET", body: "", path: "/next" });
  });
});
