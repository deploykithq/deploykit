import type { ProjectAccess } from "../../../src/shared/domain/project-access";
import type { ProjectRole } from "../../../src/shared/domain/project-role";
import type { Actor } from "../../../src/shared/application/actor";
import type { AuditEntry } from "../../../src/shared/application/audit.port";

/** Ports every module's unit tests need, without a database. */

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
