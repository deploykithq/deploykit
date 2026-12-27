import { afterAll, beforeAll, expect, it } from "vitest";

import { metricSamples } from "../../../../../src/db/schema/index";
import { createTestDb } from "../../../../support/test-db";
import { DrizzleStatusPageReadModel } from "../../../../../src/modules/monitoring/infrastructure/persistence/drizzle-status-page.read-model";

import type { DB } from "../../../../../src/db/index";

let db: DB;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await createTestDb());
}, 60_000);
afterAll(() => close?.());

const SERVICE = "00000000-0000-4000-8000-000000000001";
const at = (hour: number, minute = 0) => new Date(Date.UTC(2026, 0, 1, hour, minute));

it("counts each hour once, whatever its resolution", async () => {
  const sample = (bucket: Date, resolution: string, serviceId = SERVICE) => ({
    serviceId,
    serviceType: "application",
    resolution,
    bucket,
    cpuAvg: 0,
    cpuMax: 0,
    memAvg: 0,
    memMax: 0,
    memUsed: 0,
    netRx: 0,
    netTx: 0,
    samples: 1,
  });
  await db
    .insert(metricSamples)
    .values([
      sample(at(1), "1h"),
      sample(at(3), "1h"),
      sample(at(3, 10), "1m"),
      sample(at(3, 11), "1m"),
      sample(at(5, 30), "1m"),
      sample(at(7), "1h", "00000000-0000-4000-8000-000000000002"),
    ]);
  const views = new DrizzleStatusPageReadModel(db);
  expect(await views.measuredHours(SERVICE, at(0))).toEqual({ hours: 3, firstAt: at(1) });
  expect(await views.measuredHours(SERVICE, at(3, 5))).toEqual({ hours: 2, firstAt: at(3, 10) });
  expect(await views.measuredHours(SERVICE, at(6))).toEqual({ hours: 0, firstAt: null });
});
