import { and, eq } from "drizzle-orm";

import { projectMembers } from "../../../../db/schema/index";
import { ProjectMember } from "../../domain/project-member.entity";

import type { DB } from "../../../../db/index";
import type { NewProjectMemberT, ProjectMemberT } from "../../../../db/schema/index";
import type { ProjectRole } from "../../../../shared/domain/project-role";
import type { ProjectMemberRepository } from "../../domain/project-member.repository";

export class DrizzleProjectMemberRepository implements ProjectMemberRepository {
  /** Members that came from the database: `save` updates these, never inserts. */
  private readonly stored = new WeakSet<ProjectMember>();

  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<ProjectMember | null> {
    const row = await this.db.query.projectMembers.findFirst({
      where: eq(projectMembers.id, id),
    });
    return row ? this.toDomain(row) : null;
  }

  async findByUser(projectId: string, userId: string): Promise<ProjectMember | null> {
    const row = await this.db.query.projectMembers.findFirst({
      where: and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)),
    });
    return row ? this.toDomain(row) : null;
  }

  async save(member: ProjectMember): Promise<void> {
    const row = this.toOrm(member);
    if (this.stored.has(member)) {
      // The role is all that can change in a membership.
      await this.db
        .update(projectMembers)
        .set({ role: row.role, updatedAt: row.updatedAt })
        .where(eq(projectMembers.id, member.id));
    } else {
      await this.db.insert(projectMembers).values(row);
      this.stored.add(member);
    }
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(projectMembers).where(eq(projectMembers.id, id));
  }

  private toDomain(row: ProjectMemberT): ProjectMember {
    const member = new ProjectMember({ ...row, role: row.role as ProjectRole });
    this.stored.add(member);
    return member;
  }

  private toOrm(member: ProjectMember): NewProjectMemberT {
    const s = member.toState();
    return {
      id: s.id,
      projectId: s.projectId,
      userId: s.userId,
      role: s.role,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    };
  }
}
