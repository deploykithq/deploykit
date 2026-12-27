import "@/shared/infrastructure/env-file";

import IORedis from "ioredis";

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
// BullMQ asks for no limit of retries.
const redis = new IORedis(redisUrl, { maxRetriesPerRequest: null });

/**
 * Distributed fixed-window rate limiter backed by Redis, so limits hold
 * across multiple API processes. Returns true when the request exceeds
 * maxRequests within windowMs. Fails open if Redis answers with an error.
 */
const isRateLimited = async (
  key: string,
  maxRequests: number,
  windowMs: number,
): Promise<boolean> => {
  const redisKey = `rl:${key}`;
  try {
    const count = await redis.incr(redisKey);
    if (count === 1) {
      await redis.pexpire(redisKey, windowMs);
    }
    return count > maxRequests;
  } catch {
    // Don't take the API down if Redis hiccups
    return false;
  }
};

export { redis, isRateLimited };
