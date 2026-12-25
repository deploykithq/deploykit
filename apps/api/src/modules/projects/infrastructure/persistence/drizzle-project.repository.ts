import { eq } from "drizzle-orm";

import { projects } from "../../../../db/schema/index";
import { changedFields } from "../../../../shared/infrastructure/changed-fields";
import { Project } from "../../domain/project.entity";

import type { DB } from "../../../../db/index";
import type { NewProjectT, ProjectT } from "../../../../db/schema/index";
import type { ProjectRepository } from "../../domain/project.repository";

export class DrizzleProjectRepository implements ProjectRepository {
  /** Each project's row as last read or written, so `save` writes only changes. */
  private readonly stored = new WeakMap<Project, NewProjectT>();

  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<Project | null> {
    const row = await this.db.query.projects.findFirst({ where: eq(projects.id, id) });
    return row ? this.toDomain(row) : null;
  }

  async findByStatusPageSlug(slug: string): Promise<Project | null> {
    const row = await this.db.query.projects.findFirst({
      where: eq(projects.statusPageSlug, slug),
    });
    return row ? this.toDomain(row) : null;
  }

  async save(project: Project): Promise<void> {
    const row = this.toOrm(project);
    const before = this.stored.get(project);
    if (before) {
      const updated = await this.db
        .update(projects)
        .set(changedFields(before, row))
        .where(eq(projects.id, project.id))
        .returning({ id: projects.id });
      if (updated.length === 0) throw new Error(`Project ${project.id} does not exist`);
    } else {
      await this.db.insert(projects).values(row);
    }
    this.stored.set(project, row);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(projects).where(eq(projects.id, id));
  }

  private toDomain(row: ProjectT): Project {
    const project = new Project(row);
    this.stored.set(project, this.toOrm(project));
    return project;
  }

  private toOrm(project: Project): NewProjectT {
    const s = project.toState();
    return {
      id: s.id,
      name: s.name,
      description: s.description,
      statusPageEnabled: s.statusPageEnabled,
      statusPageSlug: s.statusPageSlug,
      statusPageTitle: s.statusPageTitle,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    };
  }
}
