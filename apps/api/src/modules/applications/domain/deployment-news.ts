import type { Application } from "./application.entity";

export interface FinishedDeployment {
  id: string;
  branch: string;
  commitHash: string | null;
}

/** Port: tells the project's channels. It never fails, nor is waited for. */
export interface DeploymentNews {
  succeeded(application: Application, deployment: FinishedDeployment): void;
  failed(application: Application, deployment: FinishedDeployment, error: string): void;
}
