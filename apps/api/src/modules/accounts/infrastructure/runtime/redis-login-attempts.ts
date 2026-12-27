import { isRateLimited } from "../../../../shared/infrastructure/redis/redis";
import { DomainError } from "../../../../shared/domain/errors";

import type { LoginAttempts } from "../../domain/login-attempts";

const MAX = 10;
const WINDOW_MS = 60_000;

/**
 * Counted here and not by URL: tRPC takes several calls in one request, and a
 * path may be written in more than one way.
 */
export const redisLoginAttempts: LoginAttempts = {
  async count(ip) {
    if (await isRateLimited(`auth:${ip}`, MAX, WINDOW_MS)) {
      throw new DomainError("TOO_MANY_REQUESTS", "Too many attempts. Try again later.");
    }
  },
};
