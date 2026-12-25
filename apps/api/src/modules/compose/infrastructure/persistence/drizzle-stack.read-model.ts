import { desc, eq, inArray } from "drizzle-orm";

import { composeServices, deployments } from "../../../../db/schema/index";

import type { SQL } from "drizzle-orm";
import type { DB } from "../../../../db/index";
import type { StackReadModel } from "../../application/queries/stack.read-model";

const summariesFrom = (db: DB, where?: SQL) =>
  db.query.composeServices.findMany({
    where,
    // What it is made of may hold credentials.
    columns: { composeFile: false, envVars: false, mounts: false },
    with: { domains: true },
    orderBy: [desc(composeServices.createdAt)],
  });

const detailFrom = (db: DB, id: string) =>
  db.query.composeServices.findFirst({
    where: eq(composeServices.id, id),
    with: { domains: true, server: true },
  });

const deploymentsFrom = (db: DB, stackId: string, limit: number) =>
  db.query.deployments.findMany({
    where: eq(deployments.composeServiceId, stackId),
    orderBy: [desc(deployments.createdAt)],
    limit,
    columns: {
      id: true,
      status: true,
      errorMessage: true,
      startedAt: true,
      finishedAt: true,
      createdAt: true,
    },
  });

type Summary = Awaited<ReturnType<typeof summariesFrom>>[number];
type Detail = NonNullable<Awaited<ReturnType<typeof detailFrom>>>;
type DeploymentView = Awaited<ReturnType<typeof deploymentsFrom>>[number];

export class DrizzleStackReadModel implements StackReadModel<Summary, Detail, DeploymentView> {
  constructor(private readonly db: DB) {}

  listAll(): Promise<Summary[]> {
    return summariesFrom(this.db);
  }

  listByProjects(projectIds: string[]): Promise<Summary[]> {
    return summariesFrom(this.db, inArray(composeServices.projectId, projectIds));
  }

  listDeployments(stackId: string, limit: number): Promise<DeploymentView[]> {
    return deploymentsFrom(this.db, stackId, limit);
  }

  async find(stackId: string): Promise<Detail | null> {
    return (await detailFrom(this.db, stackId)) ?? null;
  }
}
