/** How one deployment goes, for its record and for whoever is watching. */
export interface DeploymentReport {
  /** Secrets are taken out before it is kept or shown. */
  log(text: string): void;
  started(): Promise<void>;
  succeeded(): Promise<void>;
  failed(error: string): Promise<void>;
}

/** Port: the records of deployments under way. */
export interface DeploymentReports {
  of(deploymentId: string, stackId: string): DeploymentReport;
}
