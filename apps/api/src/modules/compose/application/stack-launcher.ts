import { DomainError } from "@/shared/domain/errors";

import type { DeployMode, StackDeployments } from "@/modules/compose/domain/stack-deployments";
import type { Stack } from "@/modules/compose/domain/stack.entity";

/** Hands a deployment to the worker, unless one is already under way. */
export class StackLauncher {
  constructor(private readonly deployments: StackDeployments) {}

  /** Returns the id of the deployment, so that its logs can be followed. */
  async launch(stack: Stack, mode: DeployMode): Promise<string> {
    if (await this.deployments.isBusy(stack.id)) {
      throw new DomainError("CONFLICT", "A deployment of this stack is already in progress");
    }
    return this.deployments.queue(stack.id, mode);
  }
}
