import { Project } from "../../domain/project.entity";
import { ProjectMember } from "../../domain/project-member.entity";

import type { Actor } from "../../../../shared/application/actor";
import type { AuditEntry } from "../../../../shared/application/audit.port";
import type { ProjectAccess } from "../../domain/project-access";
import type { ProjectMemberState } from "../../domain/project-member.entity";
import type { ProjectMemberRepository } from "../../domain/project-member.repository";
import type { ProjectRole } from "../../domain/project-role";
import type { ProjectServices, RunningServices } from "../../domain/project-services";
import type { ProjectState } from "../../domain/project.entity";
import type { ProjectRepository } from "../../domain/project.repository";
import type { DirectoryUser, UserDirectory } from "../../domain/user-directory";

/** The module's ports without a database or Docker, for unit tests. */

export class InMemoryProjectRepository implements ProjectRepository {
  readonly rows = new Map<string, ProjectState>();

  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? new Project(row) : null;
  }

  async findByStatusPageSlug(slug: string) {
    const row = [...this.rows.values()].find((r) => r.statusPageSlug === slug);
    return row ? new Project(row) : null;
  }

  async save(project: Project) {
    this.rows.set(project.id, project.toState());
  }

  async delete(id: string) {
    this.rows.delete(id);
  }
}

export class InMemoryProjectMemberRepository implements ProjectMemberRepository {
  readonly rows = new Map<string, ProjectMemberState>();

  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? new ProjectMember(row) : null;
  }

  async findByUser(projectId: string, userId: string) {
    const row = [...this.rows.values()].find(
      (r) => r.projectId === projectId && r.userId === userId,
    );
    return row ? new ProjectMember(row) : null;
  }

  async save(member: ProjectMember) {
    this.rows.set(member.id, member.toState());
  }

  async delete(id: string) {
    this.rows.delete(id);
  }
}

export class InMemoryUserDirectory implements UserDirectory {
  constructor(private readonly users: DirectoryUser[]) {}

  async findById(id: string) {
    return this.users.find((u) => u.id === id) ?? null;
  }

  async list() {
    return this.users;
  }
}

/** Everyone has the same role in every project. */
export class FixedProjectAccess implements ProjectAccess {
  constructor(private readonly role: ProjectRole | null) {}

  async roleIn() {
    return this.role;
  }

  async memberProjectIds() {
    return [];
  }
}

/** Notes each removal in `log`; one listed in `failing` is refused. */
export class RecordingProjectServices implements ProjectServices {
  readonly log: string[] = [];

  constructor(
    private readonly running: RunningServices,
    private readonly failing: string[] = [],
  ) {}

  async find() {
    return this.running;
  }

  async removeContainer(id: string) {
    this.note(`container ${id}`);
  }

  async unscheduleGameBackups(id: string) {
    this.note(`schedule ${id}`);
  }

  async removeGameServer(id: string) {
    this.note(`game ${id}`);
  }

  private note(removal: string) {
    this.log.push(removal);
    if (this.failing.includes(removal)) throw new Error(`cannot remove ${removal}`);
  }
}

export class InMemoryAuditLog {
  readonly entries: AuditEntry<string, string>[] = [];

  record = async (_actor: Actor, entry: AuditEntry<string, string>) => {
    this.entries.push(entry);
  };
}

export const actorWithRole = (role: string): Actor => ({
  user: { id: `${role}-id`, email: `${role}@example.com`, role },
  ip: "10.0.0.1",
  apiToken: null,
});
