import { getIO } from "@/shared/infrastructure/realtime/socket";

import type { MetricsFeed } from "@/modules/monitoring/domain/metrics-feed";

export const socketMetricsFeed: MetricsFeed = {
  publish({ id, name, type }, sample, parts) {
    const containers = parts.map(({ name, usage: { cpu, memUsed, memPercent } }) => ({
      name,
      cpu,
      memUsed,
      memPercent,
    }));
    try {
      getIO()
        .to(`metrics:${id}`)
        .emit("metrics:update", {
          serviceId: id,
          serviceType: type,
          serviceName: name,
          ...sample,
          ...(type === "compose" && { containers }),
        });
    } catch {
      // The socket is not ready yet.
    }
  },
};
