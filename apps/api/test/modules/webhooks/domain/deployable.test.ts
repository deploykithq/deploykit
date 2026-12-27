import { describe, expect, it } from "vitest";

import { hasUrl, isDeployedFrom } from "../../../../src/modules/webhooks/domain/deployable";

const URL = "https://github.com/acme/api.git";
const byUrl = {
  id: "a",
  repositoryUrl: URL,
  githubInstallationId: null,
  githubRepoId: null,
  webhookSecret: null,
};
const connected = { ...byUrl, githubInstallationId: "i", githubRepoId: 555 };
const fromApp = { url: URL, installationId: "i", repoId: 555 };

describe("an application by URL", () => {
  it.each([URL, "https://GitHub.com/acme/api/", "https://github.com/acme/api"])("is at %s", (url) =>
    expect(isDeployedFrom(byUrl, { url })).toBe(true),
  );

  it("is nowhere else, or nowhere at all", () => {
    expect(isDeployedFrom(byUrl, { url: "https://github.com/acme/api-2" })).toBe(false);
    expect(isDeployedFrom({ ...byUrl, repositoryUrl: null }, { url: URL })).toBe(false);
  });

  it("is also deployed by an App that is not its own", () => {
    expect(isDeployedFrom(byUrl, fromApp)).toBe(true);
  });
});

describe("a connected application", () => {
  it("goes by its ids, whatever the URL says", () => {
    expect(
      isDeployedFrom({ ...connected, repositoryUrl: "https://github.com/x/old" }, fromApp),
    ).toBe(true);
    expect(isDeployedFrom(connected, { ...fromApp, installationId: "j" })).toBe(false);
    expect(isDeployedFrom(connected, { ...fromApp, repoId: 1 })).toBe(false);
  });

  it("is never deployed by URL alone, unless asked to", () => {
    expect(isDeployedFrom(connected, { url: URL })).toBe(false);
    expect(isDeployedFrom(connected, { url: URL, repoId: 555 })).toBe(false);
    expect(hasUrl(connected, URL)).toBe(true);
  });
});
