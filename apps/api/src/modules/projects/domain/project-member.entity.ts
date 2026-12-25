import { DomainError } from "../../../shared/domain/errors";
import { isGlobalAdmin } from "../../../shared/domain/project-role";

import type { ProjectRole } from "../../../shared/domain/project-role";

export interface ProjectMemberState {
  id: string;
  projectId: string;
  userId: string;
  role: ProjectRole;
  createdAt: Date;
  updatedAt: Date;
}

export class ProjectMember {
  constructor(private state: ProjectMemberState) {}

  static create(
    projectId: string,
    user: { id: string; role: string },
    role: ProjectRole,
  ): ProjectMember {
    // Global admins don't need per-project entries (they're always admin)
    if (isGlobalAdmin(user)) {
      throw new DomainError("BAD_REQUEST", "Global admins already have full access to all projects");
    }
    const now = new Date();
    return new ProjectMember({
      id: crypto.randomUUID(),
      projectId,
      userId: user.id,
      role,
      createdAt: now,
      updatedAt: now,
    });
  }

  get id(): string {
    return this.state.id;
  }

  get projectId(): string {
    return this.state.projectId;
  }

  get userId(): string {
    return this.state.userId;
  }

  get role(): ProjectRole {
    return this.state.role;
  }

  changeRole(role: ProjectRole): void {
    this.state = { ...this.state, role, updatedAt: new Date() };
  }

  toState(): ProjectMemberState {
    return { ...this.state };
  }
}
