import type { FastifyInstance } from "fastify";

const HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-XSS-Protection": "0",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  // The API serves JSON only; a strict CSP blocks any accidental HTML/JS
  // execution from a reflected response.
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};

export const addSecurityHeaders = (server: FastifyInstance): void => {
  // Only in production: it would break plain HTTP on a development machine.
  const hsts = process.env.NODE_ENV === "production" && {
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  };
  server.addHook("onSend", async (_req, reply) => {
    reply.headers({ ...HEADERS, ...hsts });
  });
};
