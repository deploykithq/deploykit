import { DomainError } from "../../../shared/domain/errors";

import type { Actor } from "../../../shared/application/actor";

/** Port: counts how often something happens. */
export interface RateLimiter {
  /** Counts one more, and tells whether that is too many. */
  isLimited(key: string, max: number, windowMs: number): Promise<boolean>;
}

const MINUTE = 60_000;

/** One check of updates asks a site about every mod on the server. */
const CATALOG_LIMITS = { "mod-search": 30, "mod-versions": 60, "mod-updates": 6 };

/** For whatever makes DeployKit query a mod site. */
export const limitCatalog = async (
  limiter: RateLimiter,
  actor: Actor,
  use: keyof typeof CATALOG_LIMITS,
): Promise<void> => {
  if (await limiter.isLimited(`${use}:${actor.user.id}`, CATALOG_LIMITS[use], MINUTE)) {
    throw new DomainError("TOO_MANY_REQUESTS", "Too many requests, wait a minute");
  }
};
