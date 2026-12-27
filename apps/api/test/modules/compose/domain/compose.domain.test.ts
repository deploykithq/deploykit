import { describe, expect, it } from "vitest";

import { assertServiceExists, canHaveCertificate, createStackDomain } from "../../../../src/modules/compose/domain/stack-domain";
import { Stack } from "../../../../src/modules/compose/domain/stack.entity";

const input = { projectId: "p", name: "shop", composeFile: "services: {web: {}}" };
const template = {
  templateId: "blog",
  templateVersion: "1",
  sealedEnvironment: "sealed",
  mounts: [{ filePath: "a", content: "b" }],
};

describe("Stack", () => {
  it("is raw, or comes from a template", () => {
    expect(Stack.create(input).toState()).toMatchObject({
      sourceType: "raw",
      templateId: null,
      envVars: null,
      mounts: null,
      status: "idle",
    });
    expect(Stack.create(input, template).toState()).toMatchObject({
      sourceType: "template",
      templateId: "blog",
      templateVersion: "1",
      envVars: "sealed",
      mounts: template.mounts,
    });
    expect(Stack.create(input, { ...template, mounts: [] }).toState().mounts).toBeNull();
  });

  it("does not tell the public what it is made of", () => {
    const shown = Stack.create(input, template).toPublic();
    expect(shown).toMatchObject({ name: "shop", templateId: "blog" });
    for (const key of ["composeFile", "envVars", "mounts"]) expect(shown).not.toHaveProperty(key);
  });

  it("changes only through its methods", () => {
    const stack = Stack.create(input);
    stack.replaceComposeFile("new");
    stack.replaceEnvironment("env");
    stack.changeStatus("stopped");
    expect(stack.toState()).toMatchObject({
      composeFile: "new",
      envVars: "env",
      status: "stopped",
      name: "shop",
    });
    stack.toState().name = "other";
    expect(stack.name).toBe("shop");
  });
});

describe("a stack's domain", () => {
  it("belongs to one of its services", () => {
    expect(
      createStackDomain("s", { serviceName: "web", domain: "a.b", port: 1, https: true }),
    ).toMatchObject({ composeServiceId: "s", path: null, certificateResolver: "letsencrypt" });
    expect(() => assertServiceExists("web", ["web"])).not.toThrow();
    expect(() => assertServiceExists("wbe", ["web", "db"])).toThrow("Available: web, db");
  });

  it("has no certificate on sslip.io", () => {
    expect(canHaveCertificate("a.example.com")).toBe(true);
    expect(canHaveCertificate("a.1.2.3.4.sslip.io")).toBe(false);
  });
});
