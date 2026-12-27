import { eq, inArray } from "drizzle-orm";

import { projects } from "../../../../db/schema/index";
import { toPublicProject } from "../../../../shared/infrastructure/security/public-rows";

import type { SQL } from "drizzle-orm";
import type { DB } from "../../../../db/index";
import type { ProjectReadModel } from "../../application/queries/project.read-model";

const listProjects = async (db: DB, where?: SQL) => {
  const rows = await db.query.projects.findMany({
    where,
    with: { applications: true, databases: true },
    orderBy: (p, { desc }) => [desc(p.createdAt)],
  });
  return rows.map(toPublicProject);
};

const findProjectDetail = async (db: DB, id: string) => {
  const row = await db.query.projects.findFirst({
    where: eq(projects.id, id),
    with: {
      applications: { with: { domains: true } },
      databases: true,
      gameServers: {
        columns: { secretConfig: false, spec: false, appliedModEnv: false },
        with: { ports: true },
      },
    },
  });
  return row ? toPublicProject(row) : null;
};

export type ProjectSummaryView = Awaited<ReturnType<typeof listProjects>>[number];
export type ProjectDetailView = NonNullable<Awaited<ReturnType<typeof findProjectDetail>>>;

export class DrizzleProjectReadModel
  implements ProjectReadModel<ProjectSummaryView, ProjectDetailView>
{
  constructor(private readonly db: DB) {}

  listAll(): Promise<ProjectSummaryView[]> {
    return listProjects(this.db);
  }

  listByIds(ids: string[]): Promise<ProjectSummaryView[]> {
    return listProjects(this.db, inArray(projects.id, ids));
  }

  findDetail(id: string): Promise<ProjectDetailView | null> {
    return findProjectDetail(this.db, id);
  }
}
