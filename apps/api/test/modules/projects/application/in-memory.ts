import { ProjectMember } from "../../../../src/modules/projects/domain/project-member.entity";
import { Project } from "../../../../src/modules/projects/domain/project.entity";

import type { ProjectMemberState } from "../../../../src/modules/projects/domain/project-member.entity";
import type { ProjectMemberRepository } from "../../../../src/modules/projects/domain/project-member.repository";
import type {
  ApplicationRef,
  DatabaseRef,
  ProjectServices,
  RunningServices,
  StackRef,
} from "../../../../src/modules/projects/domain/project-services";
import type { ProjectState } from "../../../../src/modules/projects/domain/project.entity";
import type { ProjectRepository } from "../../../../src/modules/projects/domain/project.repository";
import type { DirectoryUser, UserDirectory } from "../../../../src/modules/projects/domain/user-directory";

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

  async removeApplication({ id }: ApplicationRef) {
    this.note(`application ${id}`);
  }

  async removeDatabase({ containerId }: DatabaseRef) {
    this.note(`database ${containerId}`);
  }

  async removeStack({ id }: StackRef) {
    this.note(`stack ${id}`);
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
