import { eq } from "drizzle-orm";

import { deployments } from "../../../../db/schema/index";
import { emitDeployStatus } from "../../../../shared/infrastructure/realtime/socket";
import { deploymentLog } from "../../../../shared/infrastructure/deployments/deployment-log";

import type { DB } from "../../../../db/index";
import type { DeploymentReport, DeploymentReports } from "../../domain/deployment-reports";

type DeploymentChanges = Partial<typeof deployments.$inferInsert>;

/** In the database and, at the same time, over the socket. */
export class LiveDeploymentReports implements DeploymentReports {
  constructor(private readonly db: DB) {}

  of(deploymentId: string, composeServiceId: string): DeploymentReport {
    const update = async (changes: DeploymentChanges): Promise<void> => {
      await this.db.update(deployments).set(changes).where(eq(deployments.id, deploymentId));
    };

    return {
      log: deploymentLog(this.db, deploymentId, "deployLogs"),
      async started() {
        await update({ status: "deploying", startedAt: new Date() });
        emitDeployStatus(deploymentId, "deploying", { composeServiceId });
      },
      async succeeded() {
        await update({ status: "success", finishedAt: new Date() });
        emitDeployStatus(deploymentId, "success", { composeServiceId });
      },
      async failed(error) {
        await update({ status: "failed", errorMessage: error, finishedAt: new Date() });
        emitDeployStatus(deploymentId, "failed", { composeServiceId, error });
      },
    };
  }
}
