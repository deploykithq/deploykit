import { and, eq } from "drizzle-orm";

import { applications, deployments } from "../../../../db/schema/index";
import { toPublicApplication } from "../../../../shared/infrastructure/security/public-rows";

import type { DB } from "../../../../db/index";
import type { DeploymentT } from "../../../../db/schema/index";
import type { ApplicationReadModel } from "../../application/queries/application.read-model";

const findDetail = async (db: DB, id: string) => {
  const row = await db.query.applications.findFirst({
    where: eq(applications.id, id),
    with: { domains: true, deployments: true },
  });
  // Sealed, for the handler to open if the caller may see it.
  return row ? { ...toPublicApplication(row), envVars: row.envVars } : null;
};

const listPreviews = async (db: DB, parentId: string) => {
  const rows = await db.query.applications.findMany({
    where: and(eq(applications.parentApplicationId, parentId), eq(applications.isPreview, true)),
    with: {
      domains: true,
      deployments: { orderBy: (d, { desc }) => [desc(d.createdAt)], limit: 1 },
    },
    orderBy: (a, { desc }) => [desc(a.createdAt)],
  });
  return rows.map(toPublicApplication);
};

export type ApplicationDetailView = NonNullable<Awaited<ReturnType<typeof findDetail>>>;
export type PreviewView = Awaited<ReturnType<typeof listPreviews>>[number];

export class DrizzleApplicationReadModel implements ApplicationReadModel<
  ApplicationDetailView,
  DeploymentT,
  PreviewView
> {
  constructor(private readonly db: DB) {}

  findDetail(id: string): Promise<ApplicationDetailView | null> {
    return findDetail(this.db, id);
  }

  listDeployments(applicationId: string, limit: number): Promise<DeploymentT[]> {
    return this.db.query.deployments.findMany({
      where: eq(deployments.applicationId, applicationId),
      orderBy: (d, { desc }) => [desc(d.createdAt)],
      limit,
    });
  }

  listPreviews(parentId: string): Promise<PreviewView[]> {
    return listPreviews(this.db, parentId);
  }
}
