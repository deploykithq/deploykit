import type { Stack } from "./stack.entity";

/** Port: tells the project's channels. It never fails, nor is waited for. */
export interface DeploymentNews {
  succeeded(stack: Stack, deploymentId: string): void;
  failed(stack: Stack, deploymentId: string, error: string): void;
}
