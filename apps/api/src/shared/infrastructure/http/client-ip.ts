import type { IncomingHttpHeaders } from "http";

/**
 * Where a request comes from. `X-Forwarded-For` only counts behind a proxy of
 * our own (`TRUST_PROXY`, e.g. Traefik): otherwise clients could write any
 * address there, to get round the limits and to spoil the audit log.
 */
export const clientIp = (req: { headers: IncomingHttpHeaders; ip: string }): string => {
  const forwarded =
    process.env.TRUST_PROXY === "true" ? String(req.headers["x-forwarded-for"] ?? "") : "";
  return forwarded.split(",")[0]!.trim() || req.ip || "unknown";
};
