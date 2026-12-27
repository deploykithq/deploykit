import { eq } from "drizzle-orm";

import { deployments } from "../../../../db/schema/index";
import { changedFields } from "../../../../shared/infrastructure/changed-fields";
import { Deployment } from "../../domain/deployment.entity";

import type { DB } from "../../../../db/index";
import type { DeploymentT } from "../../../../db/schema/index";
import type { DeploymentRepository } from "../../domain/deployment.repository";

export class DrizzleDeploymentRepository implements DeploymentRepository {
  /** The worker writes logs to the same row, so `save` must not touch them. */
  private readonly stored = new WeakMap<Deployment, DeploymentT>();

  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<Deployment | null> {
    const row = await this.db.query.deployments.findFirst({ where: eq(deployments.id, id) });
    return row ? this.toDomain(row) : null;
  }

  async save(deployment: Deployment): Promise<void> {
    const row = this.toOrm(deployment);
    const before = this.stored.get(deployment);
    if (before) {
      const changes = changedFields(before, row);
      // Drizzle refuses to set nothing.
      if (Object.keys(changes).length === 0) return;
      await this.db.update(deployments).set(changes).where(eq(deployments.id, deployment.id));
    } else {
      await this.db.insert(deployments).values(row);
    }
    this.stored.set(deployment, row);
  }

  private toDomain(row: DeploymentT): Deployment {
    const deployment = new Deployment(row);
    this.stored.set(deployment, this.toOrm(deployment));
    return deployment;
  }

  /** Same names on both sides. A column the entity lacks is a type error here. */
  private toOrm(deployment: Deployment): DeploymentT {
    return deployment.toState();
  }
}
