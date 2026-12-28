import type { Redis } from "ioredis";
import type { LiveMetrics } from "@/modules/monitoring/domain/live-metrics";
import type { LiveSample } from "@/modules/monitoring/domain/metrics";
import type { SampleStore } from "@/modules/monitoring/domain/sample-store";

const liveKey = (id: string) => `metrics:ring:${id}`;
const pendingKey = (id: string) => `metrics:pending:${id}`;
const diskKey = (id: string) => `metrics:disk:${id}`;

/** Half an hour, at one every 30 seconds. */
const LIVE_COUNT = 60;
const LIVE_TTL_SEC = 60 * 60;
/** Taken every minute: these only matter if nobody does. */
const PENDING_COUNT = 240;
const PENDING_TTL_SEC = 5 * 60;
/** Three measures may be missed. */
const DISK_TTL_SEC = 15 * 60;

const parse = (raw: string[]): LiveSample[] => raw.map((sample) => JSON.parse(sample));

export class RedisSampleStore implements SampleStore, LiveMetrics {
  constructor(private readonly redis: Redis) {}

  async of(serviceId: string): Promise<LiveSample[]> {
    return parse(await this.redis.lrange(liveKey(serviceId), 0, -1));
  }

  async add(serviceId: string, sample: LiveSample): Promise<void> {
    const raw = JSON.stringify(sample);
    await this.redis
      .pipeline()
      .rpush(liveKey(serviceId), raw)
      .ltrim(liveKey(serviceId), -LIVE_COUNT, -1)
      .expire(liveKey(serviceId), LIVE_TTL_SEC)
      .rpush(pendingKey(serviceId), raw)
      .ltrim(pendingKey(serviceId), -PENDING_COUNT, -1)
      .expire(pendingKey(serviceId), PENDING_TTL_SEC)
      .exec();
  }

  async takePending(serviceId: string): Promise<LiveSample[]> {
    const key = pendingKey(serviceId);
    const results = await this.redis.multi().lrange(key, 0, -1).del(key).exec();
    return parse((results?.[0]?.[1] as string[] | undefined) ?? []);
  }

  async diskOf(serviceIds: string[]): Promise<Map<string, number>> {
    if (serviceIds.length === 0) return new Map();
    const raw = await this.redis.mget(serviceIds.map(diskKey));
    return new Map(serviceIds.map((id, i) => [id, Number(raw[i]) || 0]));
  }

  async saveDisk(bytes: Map<string, number>): Promise<void> {
    const pipeline = this.redis.pipeline();
    for (const [id, size] of bytes) pipeline.set(diskKey(id), String(size), "EX", DISK_TTL_SEC);
    await pipeline.exec();
  }
}
