import { beforeEach, describe, expect, it, vi } from "vitest";

import { actorWithRole, InMemoryAuditLog } from "../../../shared/application/in-memory";
import { Application } from "../../../../src/modules/applications/domain/application.entity";
import { Deployment } from "../../../../src/modules/applications/domain/deployment.entity";
import { createDomain } from "../../../../src/modules/applications/domain/domain";
import { DeleteApplicationCommand } from "../../../../src/modules/applications/application/commands/delete-application.command";
import { DeleteApplicationHandler } from "../../../../src/modules/applications/application/commands/delete-application.handler";
import { DeployApplicationCommand } from "../../../../src/modules/applications/application/commands/deploy-application.command";
import { DeployApplicationHandler } from "../../../../src/modules/applications/application/commands/deploy-application.handler";
import { RemoveDomainCommand } from "../../../../src/modules/applications/application/commands/remove-domain.command";
import { RemoveDomainHandler } from "../../../../src/modules/applications/application/commands/remove-domain.handler";
import { RollbackApplicationCommand } from "../../../../src/modules/applications/application/commands/rollback-application.command";
import { RollbackApplicationHandler } from "../../../../src/modules/applications/application/commands/rollback-application.handler";
import { UpdateApplicationCommand } from "../../../../src/modules/applications/application/commands/update-application.command";
import { UpdateApplicationHandler } from "../../../../src/modules/applications/application/commands/update-application.handler";
import { DeploymentLauncher } from "../../../../src/modules/applications/application/deployment-launcher";
import { GetApplicationLogsHandler } from "../../../../src/modules/applications/application/queries/get-application-logs.handler";
import { GetApplicationLogsQuery } from "../../../../src/modules/applications/application/queries/get-application-logs.query";
import {
  FixedApplicationAccess,
  InMemoryApplicationRepository,
  InMemoryDeploymentQueue,
  InMemoryDeploymentRepository,
  InMemoryDomainRepository,
  InMemoryMaintenancePage,
  readableSecretBox,
  RecordingRuntime,
} from "./in-memory";

import type { GithubConnections } from "../../../../src/modules/applications/domain/github-connections";

/** No database, no tRPC, no mocks: a handler and in-memory ports. */

let applications: InMemoryApplicationRepository;
let deployments: InMemoryDeploymentRepository;
let domains: InMemoryDomainRepository;
let queue: InMemoryDeploymentQueue;
let audit: InMemoryAuditLog;
let api: Application;

const user = actorWithRole("viewer");
const operator = new FixedApplicationAccess("operator");
const viewer = new FixedApplicationAccess("viewer");
const stored = () => applications.rows.get(api.id)!;

beforeEach(async () => {
  applications = new InMemoryApplicationRepository();
  deployments = new InMemoryDeploymentRepository();
  domains = new InMemoryDomainRepository();
  queue = new InMemoryDeploymentQueue();
  audit = new InMemoryAuditLog();
  api = Application.create({ projectId: "p", name: "api", sourceType: "github" });
  api.runIn("container", "img:1");
  await applications.save(api);
});

describe("DeployApplicationHandler", () => {
  const deploy = (access = operator) =>
    new DeployApplicationHandler(
      access,
      applications,
      new DeploymentLauncher(applications, deployments, queue),
      audit,
    ).execute(new DeployApplicationCommand(user, api.id));

  it("records the deployment before the worker can pick it up", async () => {
    const add = vi.spyOn(queue, "add").mockImplementation(async (job) => {
      expect(deployments.rows.has(job.deploymentId)).toBe(true);
    });
    await deploy();
    expect(add).toHaveBeenCalledTimes(1);
    expect(stored().status).toBe("building");
  });

  it("queues nothing for a viewer, or while another is under way", async () => {
    await expect(deploy(viewer)).rejects.toMatchObject({ code: "FORBIDDEN" });
    queue.busy = true;
    await expect(deploy()).rejects.toMatchObject({ code: "CONFLICT" });
    expect(queue.jobs).toEqual([]);
    expect(deployments.rows.size).toBe(0);
    expect(stored().status).toBe("running");
  });
});

describe("RollbackApplicationHandler", () => {
  const events: string[] = [];
  let target: Deployment;

  beforeEach(async () => {
    events.length = 0;
    target = new Deployment({ ...Deployment.queue(api.id).toState(), imageName: "img:0" });
    await deployments.save(target);
  });

  const rollback = (runtime: RecordingRuntime) =>
    new RollbackApplicationHandler(
      operator,
      applications,
      deployments,
      domains,
      readableSecretBox,
      runtime,
      queue,
      {
        applicationChanged: (_id, status) => events.push(status),
        deploymentChanged: (_id, status) => events.push(status),
      },
      audit,
    ).execute(new RollbackApplicationCommand(user, api.id, target.id));

  it("replaces what runs with the old image", async () => {
    api.replaceEnvironment(readableSecretBox.sealEnvironment({ A: "1" }));
    await applications.save(api);
    const runtime = new RecordingRuntime();
    const { id } = await rollback(runtime);
    expect(runtime.log).toEqual(["remove", "run"]);
    expect(runtime.runs[0]).toMatchObject({ image: "img:0", environment: { A: "1" } });
    expect(stored()).toMatchObject({ containerId: "new-container", containerImage: "img:0" });
    expect(deployments.rows.get(id)?.status).toBe("success");
    expect(events).toEqual(["deploying", "success", "running"]);
    expect(queue.locked).toBe(false);
  });

  it("leaves the containers alone if the environment cannot be read", async () => {
    api.replaceEnvironment("not json");
    await applications.save(api);
    const runtime = new RecordingRuntime();
    await expect(rollback(runtime)).rejects.toThrow();
    expect(runtime.log).toEqual([]);
    expect(events).toEqual(["deploying", "failed", "error"]);
    expect(queue.locked).toBe(false);
  });

  it("frees the lock however it fails", async () => {
    await expect(rollback(new RecordingRuntime(["run"]))).rejects.toThrow("cannot run");
    expect(queue.locked).toBe(false);
    vi.spyOn(deployments, "save").mockRejectedValue(new Error("database is down"));
    await expect(rollback(new RecordingRuntime())).rejects.toThrow("database is down");
    expect(queue.locked).toBe(false);
    expect(audit.entries).toEqual([]);
  });
});

describe("UpdateApplicationHandler", () => {
  const offline: GithubConnections = {
    findInstallation: async () => ({
      findRepository: async () => {
        throw new Error("timeout");
      },
    }),
  };
  const update = (input: UpdateApplicationCommand["input"]) =>
    new UpdateApplicationHandler(operator, applications, readableSecretBox, offline, audit).execute(
      new UpdateApplicationCommand(user, api.id, input),
    );

  it("seals a secret, and never logs it", async () => {
    await update({ name: "n", sourceToken: "ghp_x", startCommand: "run --key=k" });
    expect(stored().sourceToken).toBe("sealed(ghp_x)");
    expect(audit.entries[0]?.metadata).toEqual({ name: "n", hasNewToken: true });
  });

  it("saves nothing if GitHub does not vouch for the repository", async () => {
    await expect(
      update({ name: "renamed", githubInstallationId: "i", githubRepoId: 1 }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(stored().name).toBe("api");
  });
});

describe("DeleteApplicationHandler", () => {
  const remove = (access: FixedApplicationAccess, runtime = new RecordingRuntime(["remove"])) =>
    new DeleteApplicationHandler(
      access,
      applications,
      runtime,
      new InMemoryMaintenancePage(),
      audit,
    ).execute(new DeleteApplicationCommand(user, api.id));

  it("takes a project admin, and goes on without its containers", async () => {
    await expect(remove(operator)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(applications.rows.size).toBe(1);
    await remove(new FixedApplicationAccess("admin"));
    expect(applications.rows.size).toBe(0);
  });
});

describe("RemoveDomainHandler", () => {
  it("keeps a closed application closed on the domains it has left", async () => {
    const [a, b] = ["a.example.com", "b.example.com"].map((domain) =>
      createDomain({ applicationId: api.id, domain, port: 80, https: true }),
    );
    await domains.add(a!);
    await domains.add(b!);
    api.close(undefined, 2);
    await applications.save(api);
    const page = new InMemoryMaintenancePage();
    await new RemoveDomainHandler(operator, applications, domains, page, audit).execute(
      new RemoveDomainCommand(user, a!.id),
    );
    expect(page.answersOn).toEqual(["b.example.com"]);
  });
});

describe("GetApplicationLogsHandler", () => {
  const logs = (access: FixedApplicationAccess, runtime = new RecordingRuntime()) =>
    new GetApplicationLogsHandler(access, applications, runtime).execute(
      new GetApplicationLogsQuery(user, api.id, 10),
    );

  it("shows any member the logs, and others nothing, not even that it exists", async () => {
    expect(await logs(viewer)).toBe("logs");
    expect(await logs(viewer, new RecordingRuntime(["logs"]))).toBe("");
    await expect(logs(new FixedApplicationAccess(null))).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
