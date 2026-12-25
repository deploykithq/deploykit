/** Port: the deployments waiting for, or held by, a worker. */
export interface DeploymentQueue {
  add(job: { deploymentId: string; applicationId: string; branch?: string }): Promise<void>;
  /** Whether one is queued or running. One abandoned long ago does not count. */
  isBusy(applicationId: string): Promise<boolean>;
  /**
   * Keeps any deployment of the application from starting until `release` is
   * called. Null if one is already running.
   */
  tryLock(applicationId: string): Promise<{ release(): Promise<void> } | null>;
}
