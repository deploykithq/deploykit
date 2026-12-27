import type { Redis } from "ioredis";
import type { Turns } from "@/modules/monitoring/domain/turns";

/** A key that goes away by itself. */
export class RedisTurns implements Turns {
  constructor(
    private readonly redis: Redis,
    private readonly prefix = "",
  ) {}

  async take(job: string, seconds: number): Promise<boolean> {
    return (await this.redis.set(this.prefix + job, "1", "EX", seconds, "NX")) === "OK";
  }

  async giveBack(job: string): Promise<void> {
    await this.redis.del(this.prefix + job).catch(() => {});
  }
}
