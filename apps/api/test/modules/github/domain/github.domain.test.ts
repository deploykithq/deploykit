import { expect, it } from "vitest";

import { createGithubApp, installUrlOf, toPublicApp } from "../../../../src/modules/github/domain/github-app";

const app = createGithubApp({
  appId: 1,
  slug: "deploykit-acme",
  name: "n",
  clientSecret: "sealed-client",
  privateKey: "sealed-key",
  webhookSecret: "sealed-hook",
});

it("points at the App's install page, on GitHub or an enterprise server", () => {
  const path = "/apps/deploykit-acme/installations/new";
  expect(installUrlOf(app)).toBe(`https://github.com${path}`);
  expect(installUrlOf({ ...app, webBaseUrl: "https://ghe.acme.io/" })).toBe(
    `https://ghe.acme.io${path}`,
  );
});

it("shows none of an App's secrets", () => {
  expect(JSON.stringify(toPublicApp(app))).not.toContain("sealed");
  expect(toPublicApp(app).hasClientSecret).toBe(true);
});
