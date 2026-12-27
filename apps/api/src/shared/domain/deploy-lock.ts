/** Port: keeps two deployments of a service from fighting over its containers. */
export interface DeployLock {
  /** Waits its turn, which it says first through `onWait`. */
  acquire(serviceId: string, deploymentId: string, onWait: () => void): Promise<void>;
  release(serviceId: string, deploymentId: string): Promise<void>;
}
