import { auditLogs } from "../../../../db/schema/index";

import type { DB } from "../../../../db/index";
import type { ScalingLog } from "../../domain/scaling-log";

/** In the audit log, under a user that does not exist. */
export class DrizzleScalingLog implements ScalingLog {
  constructor(private readonly db: DB) {}

  scaled: ScalingLog["scaled"] = async (application, from, to, load) => {
    const { cpuTarget, memoryTarget } = application.scalingPolicy;
    await this.db.insert(auditLogs).values({
      userEmail: "system@autoscaler",
      action: "application.autoscale",
      resourceType: "application",
      resourceId: application.id,
      resourceName: application.name,
      metadata: {
        direction: to > from ? "up" : "down",
        from,
        to,
        avgCpu: Math.round(load.cpu),
        avgMem: Math.round(load.memory),
        cpuTarget,
        memTarget: memoryTarget,
      },
    });
  };
}
