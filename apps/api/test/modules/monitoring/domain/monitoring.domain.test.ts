import { describe, expect, it } from "vitest";

import { withLive } from "../../../../src/modules/monitoring/domain/metrics";
import { overallOf, statusOf, uptimeOf } from "../../../../src/modules/monitoring/domain/status-page";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 0, 10);
const ago = (hours: number) => new Date(NOW - hours * HOUR);

describe("uptime", () => {
  it("is the share of hours that were measured", () => {
    expect(uptimeOf({ hours: 12, firstAt: ago(23.5) }, 24 * HOUR, NOW)).toBe(50);
    expect(uptimeOf({ hours: 24, firstAt: ago(23.5) }, 24 * HOUR, NOW)).toBe(100);
    expect(uptimeOf({ hours: 1, firstAt: ago(2.5) }, 24 * HOUR, NOW)).toBe(33.3);
  });

  it("does not count hours from before the service existed", () => {
    expect(uptimeOf({ hours: 3, firstAt: ago(2.5) }, 24 * 7 * HOUR, NOW)).toBe(100);
  });

  it("is never over 100, and unknown without a measure", () => {
    expect(uptimeOf({ hours: 9, firstAt: ago(1) }, 24 * HOUR, NOW)).toBe(100);
    expect(uptimeOf({ hours: 0, firstAt: null }, 24 * HOUR, NOW)).toBeNull();
  });
});

it("a page is as bad as its worst service", () => {
  expect(statusOf(false, true)).toBe("down");
  expect(statusOf(true, true)).toBe("degraded");
  expect(overallOf([])).toBe("operational");
  expect(overallOf(["operational", "degraded"])).toBe("degraded");
  expect(overallOf(["degraded", "down", "operational"])).toBe("down");
});

it("adds only the live samples newer than what is stored", () => {
  const live = [1, 2, 3].map((ts) => ({
    ts,
    cpu: 1,
    memPercent: 1,
    memUsed: 1,
    memTotal: 1,
    netRx: 1,
    netTx: 1,
  }));
  const stored = withLive([], live.slice(0, 2));
  expect(withLive(stored, live).map((p) => p.ts)).toEqual([1, 2, 3]);
});
