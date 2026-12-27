import { deployments } from "../../../../db/schema/index";
import { hasActiveComposeDeployment } from "../../../../shared/infrastructure/deployments/deploy-lock";
import { composeDeployQueue } from "./compose-deploy-queue";

import type { DB } from "../../../../db/index";
import type { DeployMode, StackDeployments } from "../../domain/stack-deployments";

export class BullmqStackDeployments implements StackDeployments {
  constructor(private readonly db: DB) {}

  isBusy(stackId: string): Promise<boolean> {
    return hasActiveComposeDeployment(stackId);
  }

  /** The row comes first: the worker, and whoever follows the logs, need it. */
  async queue(stackId: string, mode: DeployMode): Promise<string> {
    const deploymentId = crypto.randomUUID();
    await this.db
      .insert(deployments)
      .values({ id: deploymentId, composeServiceId: stackId, status: "queued" });
    await composeDeployQueue.add("deploy", { deploymentId, composeServiceId: stackId, mode });
    return deploymentId;
  }
}
