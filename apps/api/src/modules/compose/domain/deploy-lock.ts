/** Port: keeps two deployments of a stack from fighting over its containers. */
export interface DeployLock {
  /** Waits its turn, which it says first through `onWait`. */
  acquire(stackId: string, deploymentId: string, onWait: () => void): Promise<void>;
  release(stackId: string, deploymentId: string): Promise<void>;
}
