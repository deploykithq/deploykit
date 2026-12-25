/** `redeploy` recreates the containers and pulls their images again. */
export type DeployMode = "up" | "redeploy";

/** Port: the deployments of stacks, which a worker carries out. */
export interface StackDeployments {
  /** Whether one is queued or running. One abandoned long ago does not count. */
  isBusy(stackId: string): Promise<boolean>;
  /** Returns the id of the deployment. */
  queue(stackId: string, mode: DeployMode): Promise<string>;
}
