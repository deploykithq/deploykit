/** Adds to the log of a deployment. Lines bring their own end. */
export type Print = (text: string) => void;

/** Port: the logs of deployments, shown as they come. Secrets are taken out. */
export interface DeploymentLogs {
  of(deploymentId: string): Print;
}
