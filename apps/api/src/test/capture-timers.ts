import { vi } from "vitest";

/** One `setTimeout` or `setInterval`, which only runs when the test says so. */
export interface CapturedTimer {
  ms: number;
  repeats: boolean;
  /** Settles when what it started is over. */
  run: () => Promise<void>;
}

/** Runs `start`, and gives the timers it set instead of letting them go off. */
export const captureTimers = (start: () => unknown): CapturedTimer[] => {
  const timers: CapturedTimer[] = [];
  const capture = (repeats: boolean) => (callback: () => unknown, ms?: number) => {
    timers.push({ ms: ms ?? 0, repeats, run: async () => void (await callback()) });
    return 0 as any;
  };
  const spies = [
    vi.spyOn(globalThis, "setTimeout").mockImplementation(capture(false) as any),
    vi.spyOn(globalThis, "setInterval").mockImplementation(capture(true) as any),
  ];
  try {
    start();
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
  return timers;
};
