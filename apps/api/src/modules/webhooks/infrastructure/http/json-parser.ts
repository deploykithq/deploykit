import type { FastifyInstance, FastifyRequest } from "fastify";

interface WithRawBodyI {
  rawBody?: Buffer;
}

/** The bytes as they came, for requests to a webhook. */
export const rawBodyOf = (req: FastifyRequest): Buffer | undefined => (req as WithRawBodyI).rawBody;

/**
 * Replaces Fastify's own parser, for the whole API. GitHub signs the bytes it
 * sends, and writing the parsed body again may give others. They are only kept
 * for webhooks: a configuration import can be 4 MiB.
 */
export const registerJsonParser = (server: FastifyInstance): void => {
  server.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    (req, body: Buffer, done) => {
      if (req.url.startsWith("/api/webhooks/")) (req as WithRawBodyI).rawBody = body;
      try {
        done(null, body.length ? JSON.parse(body.toString("utf8")) : {});
      } catch (err) {
        done(Object.assign(err as Error, { statusCode: 400 }), undefined);
      }
    },
  );
};
