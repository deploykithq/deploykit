import {
  hasActiveDeployment,
  releaseDeployLock,
  tryAcquireDeployLock,
} from "@/shared/infrastructure/deployments/deploy-lock";
import { deployQueue } from "./deploy-queue";

import type { DeploymentQueue } from "@/modules/applications/domain/deployment-queue";

export class BullmqDeploymentQueue implements DeploymentQueue {
  async add(job: { deploymentId: string; applicationId: string; branch?: string }): Promise<void> {
    await deployQueue.add("deploy", job, { jobId: job.deploymentId });
  }

  isBusy(applicationId: string): Promise<boolean> {
    return hasActiveDeployment(applicationId);
  }

  async tryLock(applicationId: string): Promise<{ release(): Promise<void> } | null> {
    const token = crypto.randomUUID();
    if (!(await tryAcquireDeployLock(applicationId, token))) return null;
    return { release: () => releaseDeployLock(applicationId, token) };
  }
}
