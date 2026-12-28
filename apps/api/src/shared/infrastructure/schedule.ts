/** Work this process repeats by itself. It says nothing of who else does it. */
interface RepeatedWork {
  name: string;
  /** Seconds until the first time, which lets everything else start. None if missing. */
  firstAfter?: number;
  /** Seconds. */
  every: number;
  /** A failure is logged, and leaves the next time as it was. */
  run: () => Promise<unknown>;
}

export const repeat = ({ name, firstAfter, every, run }: RepeatedWork): void => {
  const attempt = async () => {
    try {
      await run();
    } catch (err) {
      console.error(`[${name}] Failed:`, err instanceof Error ? err.message : err);
    }
  };
  if (firstAfter) setTimeout(attempt, firstAfter * 1000);
  setInterval(attempt, every * 1000);
  console.log(`[${name}] Started (every ${every}s)`);
};

const HOUR = 3600;

/** Some time during that hour, in the server's own time zone. */
export const repeatDaily = (name: string, hour: number, run: () => Promise<unknown>): void =>
  repeat({
    name,
    every: HOUR,
    run: async () => {
      if (new Date().getHours() === hour) await run();
    },
  });
