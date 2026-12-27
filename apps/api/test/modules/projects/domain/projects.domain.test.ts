import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProjectMember } from "../../../../src/modules/projects/domain/project-member.entity";
import { Project } from "../../../../src/modules/projects/domain/project.entity";

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-01-01") }));
afterEach(() => vi.useRealTimers());

const later = new Date("2026-02-01");

describe("Project", () => {
  it("starts with its status page off", () => {
    expect(Project.create("Shop").toState()).toMatchObject({
      name: "Shop",
      description: null,
      statusPageEnabled: false,
      statusPageSlug: null,
      createdAt: new Date("2026-01-01"),
    });
  });

  it("changes only the details it is given, and can empty a description", () => {
    const project = Project.create("Shop", "old");
    vi.setSystemTime(later);
    project.updateDetails({ name: "Store" });
    expect(project.toState()).toMatchObject({ name: "Store", description: "old", updatedAt: later });
    project.updateDetails({ description: "" });
    expect(project.toState()).toMatchObject({ name: "Store", description: "" });
  });

  it("needs a slug to enable the status page, and stays as it was without one", () => {
    const project = Project.create("Shop");
    const before = project.toState();
    expect(() => project.configureStatusPage({ enabled: true })).toThrow("A slug is required");
    expect(project.toState()).toEqual(before);
  });

  it("clears the slug and title it is not given", () => {
    const project = Project.create("Shop");
    project.configureStatusPage({ enabled: true, slug: "shop", title: "Shop" });
    project.configureStatusPage({ enabled: false });
    expect(project.toState()).toMatchObject({ statusPageSlug: null, statusPageTitle: null });
  });

  it("does not let its state be changed from outside", () => {
    const project = Project.create("Shop");
    project.toState().name = "Hacked";
    expect(project.name).toBe("Shop");
  });
});

describe("ProjectMember", () => {
  it("cannot be a global admin", () => {
    expect(() => ProjectMember.create("p", { id: "u", role: "admin" }, "viewer")).toThrow(
      "Global admins already have full access to all projects",
    );
  });

  it("changes role", () => {
    const member = ProjectMember.create("p", { id: "u", role: "viewer" }, "viewer");
    vi.setSystemTime(later);
    member.changeRole("operator");
    expect(member.toState()).toMatchObject({ role: "operator", updatedAt: later });
  });
});
