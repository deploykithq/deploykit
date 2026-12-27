import { createConnection } from "net";

import type { HealthProbe } from "../../domain/health-check";

export const networkHealthProbe: HealthProbe = {
  async request(url, timeoutMs) {
    const signal = AbortSignal.timeout(timeoutMs);
    return (await fetch(url, { signal, redirect: "manual" })).status;
  },

  connect: (host, port, timeoutMs) =>
    new Promise((resolve, reject) => {
      const socket = createConnection({ host, port, timeout: timeoutMs });
      const end = (settle: () => void) => {
        socket.destroy();
        settle();
      };
      socket.on("connect", () => end(resolve));
      socket.on("error", (err) => end(() => reject(err)));
      socket.on("timeout", () =>
        end(() => reject(new Error(`TCP connect timed out after ${timeoutMs}ms`))),
      );
    }),
};
