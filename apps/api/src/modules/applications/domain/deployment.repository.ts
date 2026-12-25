import type { Deployment } from "./deployment.entity";

export interface DeploymentRepository {
  findById(id: string): Promise<Deployment | null>;
  /** Inserts a new deployment, or writes what changed since it was loaded. */
  save(deployment: Deployment): Promise<void>;
}
