import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  addRequestGuards,
  DEFAULT_BODY_LIMIT,
} from "../../../../src/shared/infrastructure/http/request-guards";
import { addSecurityHeaders } from "../../../../src/shared/infrastructure/http/security-headers";

import type { FastifyInstance } from "fastify";

/** What every request goes through before its route, on a real Fastify. */

const h = vi.hoisted(() => ({ asked: [] as unknown[][], limited: "" }));

vi.mock("../../../../src/shared/infrastructure/redis/redis", () => ({
  isRateLimited: async (...args: unknown[]) => {
    h.asked.push(args);
    return !!h.limited && String(args[0]).startsWith(h.limited);
  },
}));

let server: FastifyInstance;
const start = async () => {
  server = Fastify({ bodyLimit: DEFAULT_BODY_LIMIT });
  addSecurityHeaders(server);
  addRequestGuards(server);
  const ok = async () => ({ ok: true });
  // As the tRPC plugin registers it: a single route.
  await server.register(async (scope) => void scope.all("/trpc/:path", ok));
  server.post("/api/webhooks/github", ok);
  server.get("/health", ok);
};
beforeEach(async () => {
  Object.assign(h, { asked: [], limited: "" });
  await start();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await server.close();
});

const post = (url: string, bytes = 2, type = "application/json") =>
  server.inject({
    method: "POST",
    url,
    headers: { "content-type": type },
    payload: JSON.stringify("x".repeat(Math.max(0, bytes - 2))),
  });

describe("what comes in", () => {
  it("has to be JSON for tRPC, however its path is written", async () => {
    expect((await post("/trpc/a.b", 2, "text/plain")).statusCode).toBe(415);
    expect((await post("/%74rpc/a.b", 2, "text/plain")).statusCode).toBe(415);
    expect((await post("/trpc/a.b")).statusCode).toBe(200);
  });

  it("may only be large if it imports a configuration", async () => {
    const large = DEFAULT_BODY_LIMIT + 1;
    expect((await post("/trpc/a.b", large)).statusCode).toBe(413);
    expect((await post("/trpc/config.import", large)).statusCode).toBe(200);
    expect((await post("/trpc/a.b,config.import", large)).statusCode).toBe(200);
    expect((await post("/trpc/config.import", 4 * large)).statusCode).toBe(413);
    expect((await post("/api/webhooks/github", large)).statusCode).toBe(413);
  });

  it("is counted by address, webhooks twice and the rest of the server never", async () => {
    await post("/trpc/a.b");
    await post("/api/webhooks/github");
    await server.inject("/health");
    expect(h.asked).toEqual([
      ["global:127.0.0.1", 200, 60_000],
      ["global:127.0.0.1", 200, 60_000],
      ["webhook:127.0.0.1", 120, 60_000],
    ]);
  });

  it("is refused past the limit", async () => {
    h.limited = "global:";
    expect((await post("/trpc/a.b")).statusCode).toBe(429);
    h.limited = "webhook:";
    expect((await post("/trpc/a.b")).statusCode).toBe(200);
    const refused = await post("/api/webhooks/github");
    expect([refused.statusCode, refused.json()]).toEqual([
      429,
      { error: "Too many webhook requests." },
    ]);
  });

  it("is believed about its address only behind our own proxy", async () => {
    const headers = { "x-forwarded-for": "1.2.3.4, 5.6.7.8" };
    await server.inject({ url: "/trpc/a", headers });
    vi.stubEnv("TRUST_PROXY", "true");
    await server.inject({ url: "/trpc/a", headers });
    await server.inject({ url: "/trpc/a" });
    expect(h.asked.map(([key]) => key)).toEqual([
      "global:127.0.0.1",
      "global:1.2.3.4",
      "global:127.0.0.1",
    ]);
  });
});

describe("what goes out", () => {
  it("has the security headers, also when it is refused", async () => {
    for (const answer of [await server.inject("/health"), await post("/trpc/a", 2, "text/plain")]) {
      expect(answer.headers).toMatchObject({
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "x-xss-protection": "0",
        "referrer-policy": "strict-origin-when-cross-origin",
        "permissions-policy": "camera=(), microphone=(), geolocation=()",
        "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      });
      expect(answer.headers).not.toHaveProperty("strict-transport-security");
    }
  });

  it("asks for HTTPS in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await server.close();
    await start();
    expect((await server.inject("/health")).headers["strict-transport-security"]).toBe(
      "max-age=31536000; includeSubDomains",
    );
  });
});
