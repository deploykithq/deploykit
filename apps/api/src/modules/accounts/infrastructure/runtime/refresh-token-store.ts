import { redis } from "../../../../shared/infrastructure/redis/redis";

const PREFIX = "rt:";
const REVOKED_PREFIX = "rt-revoked:";
const TTL_SEC = 7 * 24 * 60 * 60; // 7 days

export const refreshTokenStore = {
  async set(token: string, userId: string): Promise<void> {
    await redis.set(`${PREFIX}${token}`, userId, "EX", TTL_SEC);
  },

  async get(token: string): Promise<string | null> {
    return redis.get(`${PREFIX}${token}`);
  },

  async del(token: string): Promise<void> {
    await redis.del(`${PREFIX}${token}`);
  },

  /** Every token of the user made before `at` is of no use from now on. */
  async revokeAll(userId: string, at: number): Promise<void> {
    await redis.set(`${REVOKED_PREFIX}${userId}`, at, "EX", TTL_SEC);
  },

  /** When that last happened, or 0. */
  async revokedAt(userId: string): Promise<number> {
    return Number(await redis.get(`${REVOKED_PREFIX}${userId}`));
  },
};
