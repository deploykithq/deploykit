import { eq } from "drizzle-orm";

import { projectMembers } from "../../../../db/schema/index";

import type { DB } from "../../../../db/index";
import type {
  ProjectMemberReadModel,
  ProjectMemberView,
} from "../../application/queries/project-member.read-model";

export class DrizzleProjectMemberReadModel implements ProjectMemberReadModel {
  constructor(private readonly db: DB) {}

  async list(projectId: string): Promise<ProjectMemberView[]> {
    const rows = await this.db.query.projectMembers.findMany({
      where: eq(projectMembers.projectId, projectId),
      with: { user: { columns: { email: true, role: true } } },
      orderBy: (m, { asc }) => [asc(m.createdAt)],
    });
    return rows.map((m) => ({
      id: m.id,
      projectId: m.projectId,
      userId: m.userId,
      role: m.role,
      email: m.user.email,
      globalRole: m.user.role,
      createdAt: m.createdAt,
    }));
  }
}
