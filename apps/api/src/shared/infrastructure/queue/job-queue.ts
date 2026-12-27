import { Queue } from "bullmq";

import { redis } from "@/shared/infrastructure/redis/redis";

interface QueueSettings {
  /** How many jobs to remember once they end. */
  keep: { completed: number; failed: number };
  /** Without it a job that fails is not tried again. */
  retry?: { attempts: number; firstDelayMs: number };
}

/** Each module makes its own, next to the worker that takes its jobs. */
export const createQueue = (name: string, { keep, retry }: QueueSettings): Queue =>
  new Queue(name, {
    connection: redis,
    defaultJobOptions: {
      removeOnComplete: { count: keep.completed },
      removeOnFail: { count: keep.failed },
      attempts: retry?.attempts ?? 1,
      ...(retry && { backoff: { type: "exponential", delay: retry.firstDelayMs } }),
    },
  });
