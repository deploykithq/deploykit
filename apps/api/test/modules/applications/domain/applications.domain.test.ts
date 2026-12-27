import { describe, expect, it } from "vitest";

import { Application } from "../../../../src/modules/applications/domain/application.entity";
import { Deployment } from "../../../../src/modules/applications/domain/deployment.entity";
import { assertValidVolume } from "../../../../src/modules/applications/domain/volume";

const create = (settings = {}) =>
  Application.create({ projectId: "p", name: "api", sourceType: "github", ...settings });

const repository = {
  installationId: "i",
  repoId: 42,
  fullName: "acme/shop",
  url: "https://github.com/acme/shop",
  defaultBranch: "trunk",
};

describe("Application", () => {
  it("keeps the defaults for what it is not given, even if explicitly undefined", () => {
    expect(create({ replicas: undefined, branch: undefined, port: 80 }).toState()).toMatchObject({
      replicas: 1,
      branch: "main",
      port: 80,
      status: "idle",
    });
  });

  it("changes nothing when any of the settings is refused", () => {
    const application = create();
    const before = application.toState();
    expect(() => application.updateSettings({ name: "x", volumes: ["/etc:/x"] })).toThrow("/etc");
    expect(application.toState()).toEqual(before);
  });

  it("tells null from not given", () => {
    const application = create({ port: 80, cpuLimit: 100 });
    application.updateSettings({ port: undefined, cpuLimit: null });
    expect(application.toState()).toMatchObject({ port: 80, cpuLimit: null });
  });

  it("drops its token when connected, and keeps the URL when disconnected", () => {
    const application = create();
    application.replaceSourceToken("sealed");
    application.connectRepository(repository);
    expect(application.toState()).toMatchObject({ sourceToken: null, githubRepoId: 42 });
    application.disconnectRepository();
    expect(application.toState()).toMatchObject({
      githubInstallationId: null,
      githubRepoId: null,
      githubRepoFullName: null,
      repositoryUrl: repository.url,
    });
  });

  it("follows the repository's default branch only from its own default", () => {
    const [untouched, chosen] = [create(), create({ branch: "dev" })];
    untouched.followDefaultBranch(repository);
    chosen.followDefaultBranch(repository);
    expect(untouched.toState().branch).toBe("trunk");
    expect(chosen.toState().branch).toBe("dev");
  });

  it("cannot close without a domain, and remembers why it closed", () => {
    const application = create();
    expect(() => application.close("x", 0)).toThrow("Add a domain first");
    application.close("Back at 5", 1);
    application.reopen();
    expect(application.toState()).toMatchObject({
      maintenanceEnabled: false,
      maintenanceMessage: "Back at 5",
    });
  });

  it("shows clients whether its secrets are set, not what they are", () => {
    const application = create();
    application.replaceSourceToken("SEALED");
    const shown = application.toPublic();
    expect(shown).toMatchObject({ hasSourceToken: true, hasWebhookSecret: false });
    expect(shown).not.toHaveProperty("sourceToken");
    expect(shown).not.toHaveProperty("webhookSecret");
  });
});

describe("Deployment", () => {
  it.each(["", "a b", "x;y", "$(id)", "a\nb"])("refuses the branch %j", (branch) => {
    expect(() => Deployment.queue("a", branch)).toThrow("Invalid branch name");
  });

  it("goes back to the commit and image of another", () => {
    const target = new Deployment({
      ...Deployment.queue("a").toState(),
      commitHash: "abc",
      imageName: "img",
    });
    expect(Deployment.rollback("a", target).toState()).toMatchObject({
      status: "deploying",
      commitHash: "abc",
      commitMessage: "Rollback to abc",
      imageName: "img",
    });
  });
});

describe("assertValidVolume", () => {
  it.each(["data:/data", "a.b-c_1:/x:ro", "/srv/app:/app", "/etcetera:/x"])(
    "takes %s",
    (volume) => {
      expect(() => assertValidVolume(volume)).not.toThrow();
    },
  );

  it.each(["/dev/sda:/x", "/lib/:/x", "/srv/../etc:/x", "-x:/x", "a:b"])("refuses %s", (volume) => {
    expect(() => assertValidVolume(volume)).toThrow();
  });
});
