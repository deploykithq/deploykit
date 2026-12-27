import { beforeEach, describe, expect, it, vi } from "vitest";

import { actorWithRole, InMemoryAuditLog } from "../../../shared/application/in-memory";
import { Stack } from "../../../../src/modules/compose/domain/stack.entity";
import { DeleteStackCommand } from "../../../../src/modules/compose/application/commands/delete-stack.command";
import { DeleteStackHandler } from "../../../../src/modules/compose/application/commands/delete-stack.handler";
import { DeployStackCommand } from "../../../../src/modules/compose/application/commands/deploy-stack.command";
import { DeployStackHandler } from "../../../../src/modules/compose/application/commands/deploy-stack.handler";
import { DeployTemplateCommand } from "../../../../src/modules/compose/application/commands/deploy-template.command";
import { DeployTemplateHandler } from "../../../../src/modules/compose/application/commands/deploy-template.handler";
import { RunStackCommand } from "../../../../src/modules/compose/application/commands/run-stack.command";
import { RunStackHandler } from "../../../../src/modules/compose/application/commands/run-stack.handler";
import { UpdateComposeFileCommand } from "../../../../src/modules/compose/application/commands/update-compose-file.command";
import { UpdateComposeFileHandler } from "../../../../src/modules/compose/application/commands/update-compose-file.handler";
import { GetContainerLogsHandler } from "../../../../src/modules/compose/application/queries/get-container-logs.handler";
import { GetContainerLogsQuery } from "../../../../src/modules/compose/application/queries/get-container-logs.query";
import { StackLauncher } from "../../../../src/modules/compose/application/stack-launcher";
import {
  FixedStackAccess,
  InMemoryStackDeployments,
  InMemoryStackDomainRepository,
  InMemoryStackRepository,
  listFiles,
  readableEnvironment,
  RecordingStackRuntime,
} from "./in-memory";

import type { ResolvedTemplate, Template } from "../../../../src/modules/compose/domain/template-catalog";

/** No database, no tRPC, no mocks: a handler and in-memory ports. */

let stacks: InMemoryStackRepository;
let domains: InMemoryStackDomainRepository;
let runtime: RecordingStackRuntime;
let deployments: InMemoryStackDeployments;
let audit: InMemoryAuditLog;
let shop: Stack;

const user = actorWithRole("viewer");
const operator = new FixedStackAccess("operator");
const viewer = new FixedStackAccess("viewer");
const admin = new FixedStackAccess("admin");
const stored = () => stacks.rows.get(shop.id)!;

beforeEach(async () => {
  stacks = new InMemoryStackRepository();
  domains = new InMemoryStackDomainRepository();
  runtime = new RecordingStackRuntime();
  deployments = new InMemoryStackDeployments();
  audit = new InMemoryAuditLog();
  shop = Stack.create({ projectId: "p", name: "shop", composeFile: "web,db" });
  await stacks.save(shop);
});

describe("DeployTemplateHandler", () => {
  const resolved: ResolvedTemplate = {
    domains: [{ service: "web", host: "x.1.2.3.4.sslip.io", port: 80 }],
    environment: { KEY: "generated" },
    mounts: [],
    secrets: { key: "generated" },
  };
  const template = {
    id: "blog",
    version: "1",
    composeFile: "web,db",
    isRouted: true,
    resolve: vi.fn(() => resolved),
  } satisfies Template;
  const generate = vi.fn(async () => "made.up");

  const deploy = (found: Template = template, access = operator) =>
    new DeployTemplateHandler(
      access,
      stacks,
      domains,
      listFiles,
      { find: async () => found },
      { generate },
      readableEnvironment,
      new StackLauncher(deployments),
      audit,
    ).execute(new DeployTemplateCommand(user, { templateId: "blog", projectId: "p", name: "new" }));

  beforeEach(() => vi.clearAllMocks());

  it("stores the stack and its domains, and deploys it", async () => {
    const result = await deploy();
    expect(template.resolve).toHaveBeenCalledWith("made.up");
    expect(stacks.rows.get(result.composeServiceId)!.envVars).toBe('{"KEY":"generated"}');
    expect([...domains.rows.values()]).toMatchObject([{ serviceName: "web", https: false }]);
    expect(deployments.queued).toEqual([{ stackId: result.composeServiceId, mode: "up" }]);
    expect(result).toMatchObject({ deploymentId: "deployment-1", secrets: { key: "generated" } });
  });

  it("asks for no hostname if nothing is routed", async () => {
    await deploy({ ...template, isRouted: false, resolve: () => ({ ...resolved, domains: [] }) });
    expect(generate).not.toHaveBeenCalled();
    expect(domains.rows.size).toBe(0);
  });

  it("stores nothing if it routes to a service it lacks, or for a viewer", async () => {
    await expect(deploy({ ...template, composeFile: "db" })).rejects.toThrow('service "web"');
    await expect(deploy(template, viewer)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(stacks.rows.size).toBe(1);
    expect(audit.entries).toEqual([]);
  });
});

describe("DeployStackHandler", () => {
  it("does not deploy twice at once", async () => {
    const handler = new DeployStackHandler(operator, stacks, new StackLauncher(deployments), audit);
    const command = new DeployStackCommand(user, shop.id, "redeploy");
    expect(await handler.execute(command)).toEqual({ deploymentId: "deployment-1" });
    await expect(handler.execute(command)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(audit.entries).toHaveLength(1);
  });
});

describe("UpdateComposeFileHandler", () => {
  it("keeps the old file if the new one is broken", async () => {
    const handler = new UpdateComposeFileHandler(operator, stacks, listFiles, audit);
    const update = (file: string) =>
      handler.execute(new UpdateComposeFileCommand(user, shop.id, file));
    await expect(update("broken")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(stored().composeFile).toBe("web,db");
    await update("api");
    expect(stored().composeFile).toBe("api");
  });
});

describe("RunStackHandler", () => {
  const run = (action: "stop" | "start" | "restart") =>
    new RunStackHandler(operator, stacks, runtime, audit).execute(
      new RunStackCommand(user, shop.id, action),
    );

  it("remembers how it left the stack", async () => {
    await run("stop");
    expect(stored().status).toBe("stopped");
    await run("restart");
    expect(stored().status).toBe("running");
    expect(runtime.calls).toEqual(["stop", "restart"]);
  });

  it("does not if Compose fails", async () => {
    runtime.error = new Error("no such project");
    await expect(run("start")).rejects.toThrow("no such project");
    expect(stored().status).toBe("idle");
    expect(audit.entries).toEqual([]);
  });
});

describe("DeleteStackHandler", () => {
  const remove = (access: FixedStackAccess) =>
    new DeleteStackHandler(access, stacks, runtime, audit).execute(
      new DeleteStackCommand(user, shop.id),
    );

  it("goes on if its server is gone", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    runtime.error = new Error("unreachable");
    await remove(admin);
    expect(stacks.rows.size).toBe(0);
    warn.mockRestore();
  });

  it("takes a project admin", async () => {
    await expect(remove(operator)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(runtime.calls).toEqual([]);
  });
});

describe("GetContainerLogsHandler", () => {
  it("reads only the stack's own containers", async () => {
    const read = (containerId: string) =>
      new GetContainerLogsHandler(viewer, stacks, runtime).execute(
        new GetContainerLogsQuery(user, shop.id, containerId, 10),
      );
    expect(await read("c1")).toEqual({ logs: "logs" });
    await expect(read("postgres")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(runtime.calls).toEqual(["containers", "logs c1 10", "containers"]);
  });
});
