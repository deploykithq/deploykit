import { DomainError } from "../../../shared/domain/errors";

export interface ProjectState {
  id: string;
  name: string;
  description: string | null;
  statusPageEnabled: boolean;
  statusPageSlug: string | null;
  statusPageTitle: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export class Project {
  constructor(private state: ProjectState) {}

  static create(name: string, description?: string): Project {
    const now = new Date();
    return new Project({
      id: crypto.randomUUID(),
      name,
      description: description ?? null,
      statusPageEnabled: false,
      statusPageSlug: null,
      statusPageTitle: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  get id(): string {
    return this.state.id;
  }

  get name(): string {
    return this.state.name;
  }

  /** Changes only what it is given. */
  updateDetails(details: { name?: string; description?: string }): void {
    this.change({
      name: details.name ?? this.state.name,
      description: details.description ?? this.state.description,
    });
  }

  /** The slug and title it is not given are cleared. */
  configureStatusPage(page: { enabled: boolean; slug?: string; title?: string }): void {
    if (page.enabled && !page.slug) {
      throw new DomainError("BAD_REQUEST", "A slug is required to enable the status page");
    }
    this.change({
      statusPageEnabled: page.enabled,
      statusPageSlug: page.slug ?? null,
      statusPageTitle: page.title ?? null,
    });
  }

  toState(): ProjectState {
    return { ...this.state };
  }

  private change(changes: Partial<ProjectState>): void {
    this.state = { ...this.state, ...changes, updatedAt: new Date() };
  }
}
