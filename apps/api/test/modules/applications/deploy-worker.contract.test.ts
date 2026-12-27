import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applications,
  deployments,
  domains,
  githubApps,
  projects,
} from "../../../src/db/schema/index";

import type { AddressInfo } from "node:net";
import type { DB } from "../../../src/db/index";

/**
 * What happens to a job of the `deploy` queue: the real worker on a real
 * database, cloning real repositories with git. BullMQ, Docker, the scanner,
 * GitHub, the lock, the socket and notifications are faked. Written against the
 * worker as it was before it joined this module; only the paths it is imported
 * from have changed since. Two are the exception: a token stayed in `.git`, and
 * what a remote server could not build was left there, `.env` included. Since
 * then one that does not work gives way to what ran before.
 */

const h = vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  delete process.env.SCAN_ENABLED;
  return {
    db: undefined as any,
    process: undefined as unknown as (job: { data: any }) => Promise<void>,
    options: undefined as any,
    /** Every effect but logs, in order, as [what, ...arguments]. */
    calls: [] as unknown[][],
    fail: {} as Record<string, Error>,
    remote: false,
    busy: false,
    gone: false,
    logged: "",
    declared: [] as string[],
    /** Unless told otherwise, what it was started with. */
    mounts: undefined as any[] | undefined,
    onBuild: undefined as undefined | ((context: string) => unknown),
    /** The scanner's report, or why it failed. */
    scan: "" as string | Error,
    scanned: [] as string[][],
    tools: {} as Record<string, number>,
    spawned: [] as [string, string[]][],
  };
});

const did = (what: string, ...args: unknown[]) => {
  h.calls.push([what, ...args]);
  if (h.fail[what]) throw h.fail[what];
};

vi.mock("child_process", async (orig) => {
  const real = await orig<typeof import("node:child_process")>();
  const { EventEmitter } = await import("node:events");
  return {
    ...real,
    // Nixpacks and Buildpacks: what is in `tools` is installed, and exits with that.
    spawn: (command: string, args: string[], options: any) => {
      if (command === "git") return real.spawn(command, args, options);
      h.spawned.push([command, args]);
      const child: any = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      setImmediate(() => {
        const code = h.tools[command];
        if (code === undefined) return child.emit("error", new Error(`${command} ENOENT`));
        child.stdout.emit("data", `${command} says hi\n`);
        child.emit("close", code);
      });
      return child;
    },
    execFile: (_command: string, args: string[], _options: unknown, done: any) => {
      h.scanned.push(args);
      if (h.scan instanceof Error) done(h.scan, "", h.scan.message);
      else done(null, h.scan, "");
    },
  };
});
// As if the API ran outside a container, wherever the tests do.
vi.mock("fs", async (orig) => {
  const real = await orig<typeof import("node:fs")>();
  return { ...real, existsSync: (path: string) => path !== "/.dockerenv" && real.existsSync(path) };
});
vi.mock("bullmq", async (orig) => ({
  ...(await orig<typeof import("bullmq")>()),
  Worker: class {
    constructor(queue: string, processor: any, options: any) {
      h.process = processor;
      h.options = { queue, ...options };
    }
    on() {}
  },
}));
vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/shared/infrastructure/redis/redis", () => ({
  redis: {},
  isRateLimited: vi.fn(),
}));
vi.mock("../../../src/shared/infrastructure/queue/job-queue", () => ({
  createQueue: () => ({}),
}));
vi.mock("../../../src/shared/infrastructure/deployments/deploy-lock", () => ({
  hasActiveDeployment: vi.fn(),
  tryAcquireDeployLock: vi.fn(),
  acquireDeployLock: async (id: string, token: string, onWait: () => void) => {
    did("lock", id, token);
    if (h.busy) onWait();
  },
  releaseDeployLock: async (id: string, token: string) => did("unlock", id, token),
}));
vi.mock("../../../src/shared/infrastructure/realtime/socket", () => ({
  emitDeployLog: (_id: string, text: string) => void (h.logged += text),
  emitDeployStatus: (...args: unknown[]) => did("status", ...args),
  emitServiceStatus: vi.fn(),
}));
vi.mock("../../../src/modules/notifications/infrastructure/runtime/notifier", () => ({
  fireNotification: async (event: unknown) => {
    did("notify", event);
    throw new Error("nobody listens");
  },
}));
vi.mock("../../../src/modules/applications/infrastructure/runtime/github-status", () => ({
  publishDeployStatus: async (...args: unknown[]) => did("github", ...args),
  reportDeployOutcome: async (...args: unknown[]) => did("outcome", ...args),
  upsertPreviewComment: vi.fn(),
}));
vi.mock("../../../src/modules/github/infrastructure/runtime/github-app", () => ({
  getInstallationById: async (id: string) => (h.fail.installation ? null : { id }),
  getInstallationToken: async () => {
    did("token");
    return "ghs_app";
  },
}));
vi.mock("../../../src/shared/infrastructure/docker/docker-daemon", () => ({
  docker: {
    getImage: (tag: string) => ({
      remove: async () => {
        did("untag", tag);
        throw Object.assign(new Error("no such image"), { statusCode: 404 });
      },
    }),
    buildImage: async ({ context, src }: any, options: any) => {
      await h.onBuild?.(context);
      did("build", { ...options, src });
      return {};
    },
    modem: {
      followProgress: (_stream: unknown, done: any, event: any) => {
        event({ stream: "Step 1/1\n" });
        done(null);
      },
    },
  },
}));
vi.mock("../../../src/shared/infrastructure/docker/docker-for-server", () => {
  let started: any;
  const start = (what: string) => async (options: any) => {
    started = options;
    did(what, options);
    return "new-container";
  };
  const docker = {
    pullImage: async (image: string) => did("pull", image),
    removeServiceContainers: async (id: string) => did("remove", id),
    hasImage: async () => !h.gone,
    getImageVolumes: async () => {
      if (h.fail.volumes) throw h.fail.volumes;
      return h.declared;
    },
    getContainerMounts: async () =>
      h.mounts ??
      (started.volumes ?? []).map((volume: string) => {
        const [name, destination] = volume.split(":");
        return { name, source: `/var/lib/${name}`, destination, rw: true };
      }),
    deployApp: start("deployApp"),
    createAndStart: start("createAndStart"),
  };
  return { getDockerForServer: async () => ({ docker, isRemote: h.remote }) };
});
vi.mock("../../../src/modules/applications/infrastructure/source/remote-builder", () => ({
  RemoteBuilder: class {
    async gitClone({ onLog, ...options }: any) {
      did("remote clone", options);
    }
    async gitGetCommitInfo() {
      return { hash: "b".repeat(40), message: "far" };
    }
    async writeEnvFile(path: string, env: unknown) {
      did("remote env", path, env);
    }
    async buildImage(path: string, tag: string, file: string, onLog: any, args: unknown) {
      onLog("remote step\n");
      did("remote build", path, tag, file, args);
    }
    async cleanup(path: string) {
      did("remote cleanup", path);
    }
  },
}));

let db: DB;
let close: () => Promise<void>;
let repository: string;
let head: string;
let featureHead: string;
let projectId: string;
let appId: string;
let deploymentId: string;

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd: repository,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
const write = (path: string, content: string) => {
  mkdirSync(dirname(join(repository, path)), { recursive: true });
  writeFileSync(join(repository, path), content);
};
const json = (value: unknown) => JSON.stringify(value);

beforeAll(async () => {
  repository = mkdtempSync(join(tmpdir(), "dk-repo-"));
  git("init", "-b", "main");
  write("Dockerfile", "FROM scratch\n");
  write("index.js", "1\n");
  write("next/package.json", json({ dependencies: { next: "1" } }));
  write("next/pnpm-lock.yaml", "");
  write("vite/package.json", json({ devDependencies: { vite: "1" } }));
  write("node/package.json", json({ dependencies: { express: "1" }, main: "server.js" }));
  write("node/package-lock.json", "{}");
  write("go/go.mod", "module x\n");
  write("python/requirements.txt", "x\n");
  write("nothing/readme.md", "x\n");
  write("mono/pnpm-workspace.yaml", "packages: ['web']\n");
  write("mono/web/package.json", json({ name: "web", dependencies: { vite: "1" } }));
  write("ignoring/Dockerfile", "FROM scratch\n");
  write("ignoring/.dockerignore", "# no\nsecret\n");
  write("ignoring/secret/key", "x");
  write("ignoring/kept", "x");
  git("add", ".");
  git("commit", "-m", "First words");
  head = git("rev-parse", "HEAD");
  git("checkout", "-b", "feature/x");
  git("commit", "--allow-empty", "-m", "Feature");
  featureHead = git("rev-parse", "HEAD");
  git("checkout", "main");

  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  const { startDeployWorker } =
    await import("../../../src/modules/applications/applications.module");
  startDeployWorker();
}, 60_000);
afterAll(async () => {
  rmSync(repository, { recursive: true, force: true });
  await close?.();
});

const configure = (values: Partial<typeof applications.$inferInsert>) =>
  db.update(applications).set(values).where(eq(applications.id, appId));
const addDomain = (values: object = {}) =>
  db
    .insert(domains)
    .values({ applicationId: appId, domain: "web.io", port: 8080, https: true, ...values } as any);
const queue = async (values: Partial<typeof deployments.$inferInsert> = {}) => {
  deploymentId = (
    await db
      .insert(deployments)
      .values({ applicationId: appId, status: "queued", ...values })
      .returning()
  )[0]!.id;
};
const environment = async (variables: Record<string, string>) =>
  (await import("../../../src/shared/infrastructure/security/encryption")).encryptEnvVars(
    variables,
  );

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const level of ["log", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation(() => {});
  }
  await db.delete(projects);
  projectId = (await db.insert(projects).values({ name: "p" }).returning())[0]!.id;
  appId = (
    await db
      .insert(applications)
      .values({
        projectId,
        name: "web",
        sourceType: "git",
        repositoryUrl: repository,
        branch: "main",
        buildType: "dockerfile",
        port: 3000,
        healthCheckType: "none",
      })
      .returning()
  )[0]!.id;
  await queue();
  Object.assign(h, { calls: [], fail: {}, remote: false, busy: false, logged: "", declared: [] });
  Object.assign(h, {
    gone: false,
    mounts: undefined,
    onBuild: undefined,
    scan: "",
    scanned: [],
    tools: {},
  });
  h.spawned = [];
});

const run = (job: object = {}) =>
  h.process({ data: { deploymentId, applicationId: appId, ...job } }).then(
    () => "ok",
    (err: Error) => err.message,
  );
const deployment = async () =>
  (await db.query.deployments.findFirst({ where: eq(deployments.id, deploymentId) }))!;
const application = async () =>
  (await db.query.applications.findFirst({ where: eq(applications.id, appId) }))!;
const all = (what: string) => h.calls.filter(([name]) => name === what).map((c) => c.slice(1));
const call = (what: string) => all(what)[0] as any[];
const order = () => h.calls.map(([name]) => name);
const checkout = () => join(tmpdir(), "deploykit-builds", deploymentId);

it("takes two applications at a time, and never a job twice", () => {
  expect(h.options).toMatchObject({
    queue: "deploy",
    concurrency: 2,
    maxStalledCount: 0,
    lockDuration: 120_000,
  });
});

describe("a deployment from a repository", () => {
  it("clones, builds, replaces what runs and records it", async () => {
    await configure({ envVars: await environment({ A: "1", B: "x y" }), buildArgs: { ARG: "v" } });
    await configure({ cpuLimit: 500, memoryLimit: 256 });
    let dotenv = "";
    h.onBuild = async (context) => {
      dotenv = readFileSync(join(context, ".env"), "utf8");
      expect(await deployment()).toMatchObject({ status: "building", startedAt: expect.any(Date) });
    };
    expect(await run()).toBe("ok");

    const image = `deploykit/web:${head.slice(0, 12)}`;
    expect(order()).toEqual([
      "lock",
      "status",
      "github",
      "untag",
      "build",
      "status",
      "remove",
      "createAndStart",
      "status",
      "outcome",
      "notify",
      "unlock",
    ]);
    expect(dotenv).toBe("A=1\nB=x y");
    expect(call("build")[0]).toMatchObject({
      t: image,
      dockerfile: "./Dockerfile",
      // What it runs with is not baked in.
      buildargs: { ARG: "v" },
    });
    expect(call("build")[0].src).toContain("index.js");
    expect(call("build")[0].src).not.toContain(".git/config");
    expect(call("remove")).toEqual([appId]);
    expect(call("createAndStart")[0]).toMatchObject({
      name: "dk-web",
      image,
      env: ["A=1", "B=x y"],
      networkName: "deploykit-network",
      ports: [{ host: 3000, container: 3000 }],
      skipPull: true,
      cpuMillicores: 500,
      memoryMb: 256,
      labels: {
        "deploykit.managed": "true",
        "deploykit.project": projectId,
        "deploykit.service": appId,
        "deploykit.deployment": deploymentId,
      },
    });
    expect(call("createAndStart")[0].volumes).toBeUndefined();
    expect(await deployment()).toMatchObject({
      status: "success",
      commitHash: head,
      commitMessage: "First words",
      imageName: image,
      finishedAt: expect.any(Date),
      errorMessage: null,
      scanStatus: null,
    });
    expect(await application()).toMatchObject({
      status: "running",
      containerId: "new-container",
      containerImage: image,
    });
    expect(existsSync(checkout())).toBe(false);
  });

  it("tells whoever watches, GitHub and the project", async () => {
    await run();
    expect(all("status")).toEqual([
      [deploymentId, "building", { applicationId: appId }],
      [deploymentId, "deploying", { applicationId: appId }],
      [deploymentId, "success", { applicationId: appId, containerId: "new-container" }],
    ]);
    expect(all("github")).toEqual([
      [deploymentId, "pending", { description: "Building", sha: head }],
    ]);
    expect(all("outcome")).toEqual([
      [deploymentId, appId, "success", { description: "Deployed", sha: head }],
    ]);
    const short = head.slice(0, 7);
    expect(all("notify")).toEqual([
      [
        {
          event: "deploy.success",
          projectId,
          title: "Deploy succeeded: web",
          message: `web deployed successfully (${short}).`,
          meta: {
            applicationId: appId,
            applicationName: "web",
            deploymentId,
            commitHash: short,
            branch: "main",
          },
        },
      ],
    ]);
    const lines = [
      "Loading application configuration",
      "Clone complete.",
      `Commit: ${short} - First words`,
      "Step 1/1",
      "── Deploying ─",
      "Stopping previous container(s)",
      "Container started: new-container",
      "✓ Deployment successful!",
    ];
    const at = lines.map((line) => h.logged.indexOf(line));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    await vi.waitFor(async () =>
      expect((await deployment()).buildLogs).toHaveLength(h.logged.length),
    );
  });

  it("closes the commit it was asked for, if the branch moved on", async () => {
    const queued = "a".repeat(40);
    await queue({ commitHash: queued });
    await run();
    expect(all("github")).toEqual([
      [deploymentId, "pending", { description: "Building", sha: head }],
      [deploymentId, "success", { description: "Superseded by a newer commit", sha: queued }],
    ]);

    // Told already when it was queued.
    h.calls = [];
    await queue({ commitHash: head });
    await run();
    expect(all("github")).toEqual([]);

    // A webhook brings its message too: there is nothing new to record.
    await queue({ commitHash: head, commitMessage: "First words" });
    expect(await run()).toBe("ok");
  });

  it("may be of another branch, once", async () => {
    await run({ branch: "feature/x" });
    expect(await deployment()).toMatchObject({ commitHash: featureHead, commitMessage: "Feature" });
    expect((call("notify")[0] as any).meta.branch).toBe("feature/x");
    expect((await application()).branch).toBe("main");
    expect(await run({ branch: "x; rm -rf /" })).toMatch(/Invalid git ref/);
  });

  it("waits for the one before it", async () => {
    h.busy = true;
    await run();
    expect(call("lock")).toEqual([appId, deploymentId]);
    expect(h.logged).toContain("Another deployment of this application is in progress");
    expect(h.calls.at(-1)).toEqual(["unlock", appId, deploymentId]);
  });

  it("uses what was edited while it was built", async () => {
    h.onBuild = async () => {
      await configure({ port: 4000, envVars: await environment({ NEW: "1" }), branch: "other" });
      await addDomain();
    };
    expect(await run()).toBe("ok");
    expect(call("deployApp")[0]).toMatchObject({
      env: ["NEW=1"],
      port: 4000,
      domains: [{ domain: "web.io", https: true, port: 8080 }],
    });
    expect((await application()).branch).toBe("other");
  });

  it("prints no secrets", async () => {
    await configure({ buildType: "nixpacks", startCommand: "API_TOKEN=hunter2222 run" });
    h.tools = { nixpacks: 0 };
    await run();
    expect(h.logged).toContain("custom start command");
    expect(h.logged).not.toContain("hunter2222");
  });
});

describe("what it runs", () => {
  it("is routed by its domains, with every replica", async () => {
    await configure({ replicas: 3, port: null });
    await addDomain();
    await run();
    expect(call("deployApp")[0]).toMatchObject({
      name: "dk-web",
      port: 3000,
      replicas: 3,
      skipPull: true,
      labels: {
        "deploykit.project": projectId,
        "deploykit.service": appId,
        "deploykit.deployment": deploymentId,
        "deploykit.commit": head,
      },
    });
    expect(h.logged).toContain("Replicas: 3");
    expect(h.logged).toContain("  → https://web.io\n");
    expect((call("outcome") as any)[3].description).toBe("Deployed to web.io");
  });

  it("is a single one without a domain, as they would share its port", async () => {
    await configure({ replicas: 3 });
    await run();
    expect(all("createAndStart")).toHaveLength(1);
    expect(h.logged).toContain("Replicas require a domain");
  });

  it("may be an image that is not ours, which is pulled", async () => {
    await configure({ sourceType: "docker_image", repositoryUrl: "nginx:1", port: null });
    expect(await run()).toBe("ok");
    expect(order().slice(0, 5)).toEqual(["lock", "status", "pull", "status", "remove"]);
    expect(call("pull")).toEqual(["nginx:1"]);
    expect(call("createAndStart")[0]).toMatchObject({
      image: "nginx:1",
      skipPull: false,
      ports: [],
    });
    expect(await deployment()).toMatchObject({ imageName: "nginx:1", commitHash: null });
    expect((call("notify")[0] as any).message).toBe("web deployed successfully.");
  });

  it("keeps the data of the volumes its image declares", async () => {
    await configure({ volumes: ["data:/data"] });
    h.declared = ["/data", "/var/lib/x"];
    await run();
    expect(call("createAndStart")[0].volumes).toEqual([
      "data:/data",
      "dk-web-var-lib-x:/var/lib/x",
    ]);
    expect(h.logged).toContain("Auto-mapped image volume: dk-web-var-lib-x:/var/lib/x");
    expect(h.logged).toContain("✓ Persistent volumes verified");
  });

  it("fails if a volume is missing, but not if the image cannot be looked into", async () => {
    await configure({ volumes: ["data:/data"] });
    h.fail = { volumes: new Error("odd") };
    expect(await run()).toBe("ok");
    expect(h.logged).toContain("could not inspect image volumes: odd");
    h.mounts = [{ name: "other", source: "/x", destination: "/data", rw: true }];
    expect(await run()).toMatch(/volume\(s\) not applied to the container: data:\/data/);
  });

  it("starts even if what ran before cannot be removed", async () => {
    h.fail = { remove: new Error("stuck") };
    expect(await run()).toBe("ok");
    expect(h.logged).toContain("could not remove previous container(s): stuck");
  });
});

describe("how it is built", () => {
  const generated = async (rootDirectory: string) => {
    let dockerfile = "";
    await configure({ rootDirectory });
    h.calls = [];
    h.onBuild = (context) => {
      const name = ["Dockerfile.deploykit", "Dockerfile"].find((f) => existsSync(join(context, f)));
      dockerfile = readFileSync(join(context, name!), "utf8");
    };
    const outcome = await run();
    return outcome === "ok" ? dockerfile : outcome;
  };

  it("guesses a Dockerfile if there is none", async () => {
    const expected: Record<string, string[]> = {
      next: ["pnpm install --frozen-lockfile", ".next/standalone", "EXPOSE 3000"],
      vite: ["RUN npm install", "/app/dist /usr/share/nginx/html"],
      node: ["RUN npm ci", 'CMD ["node", "server.js"]'],
      go: ["FROM golang", "EXPOSE 3000"],
      python: ["requirements.txt", '"--port", "3000"'],
      "mono/web": ['pnpm --filter="web..." build', "/app/web/dist /usr/share/nginx/html"],
    };
    for (const [directory, parts] of Object.entries(expected)) {
      const dockerfile = await generated(directory);
      for (const part of parts) expect(dockerfile, directory).toContain(part);
    }
    expect(call("build")[0].dockerfile).toBe("./Dockerfile.deploykit");
    expect(await generated("nothing")).toMatch(/could not auto-detect project type/);
  });

  it("leaves out what .dockerignore says", async () => {
    await configure({ rootDirectory: "ignoring/" });
    await run();
    expect(call("build")[0].src.sort()).toEqual([".dockerignore", "Dockerfile", "kept"]);
  });

  it("never leaves the repository", async () => {
    for (const rootDirectory of ["../x", "a/../../x", "/etc"]) {
      await configure({ rootDirectory });
      expect(await run()).toBe(`Invalid root directory: "${rootDirectory}"`);
    }
    await configure({ rootDirectory: null, dockerfilePath: "../Dockerfile" });
    expect(await run()).toBe("Dockerfile path escapes the build context");
    expect(all("build")).toEqual([]);
  });

  it("uses Nixpacks, or a Dockerfile if that cannot", async () => {
    await configure({ buildType: "nixpacks", startCommand: "npm run x" });
    h.tools = { nixpacks: 0 };
    await run();
    const image = `deploykit/web:${head.slice(0, 12)}`;
    expect(h.spawned).toEqual([
      ["nixpacks", ["build", checkout(), "--name", image, "--start-cmd", "npm run x"]],
    ]);
    expect(h.logged).toContain("nixpacks says hi");
    expect(all("build")).toEqual([]);
    for (const tools of [{ nixpacks: 1 }, {}]) {
      h.tools = tools as any;
      h.calls = [];
      expect(await run()).toBe("ok");
      expect(all("build")).toHaveLength(1);
    }
  });

  it("uses Buildpacks, and fails if that does", async () => {
    await configure({ buildType: "buildpacks" });
    h.tools = { pack: 0 };
    expect(await run()).toBe("ok");
    expect(h.spawned[0]![1]).toContain("heroku/builder:24");
    h.tools = { pack: 3 };
    expect(await run()).toBe("Buildpack build failed with exit code 3");
  });
});

describe("the scan", () => {
  const report = json({
    Results: [
      {
        Vulnerabilities: [
          { VulnerabilityID: "L", PkgName: "p", Severity: "LOW" },
          { VulnerabilityID: "C", PkgName: "p", Severity: "CRITICAL", FixedVersion: "2" },
          { VulnerabilityID: "?", PkgName: "p" },
        ],
      },
      { Vulnerabilities: null },
    ],
  });

  it("is only done if asked for, and stops nothing", async () => {
    await run();
    expect(h.scanned).toEqual([]);

    await configure({ scanEnabled: true });
    h.scan = report;
    expect(await run()).toBe("ok");
    expect(h.scanned[0]!.at(-1)).toBe(`deploykit/web:${head.slice(0, 12)}`);
    expect(h.logged).toContain("Scan: 1 critical, 0 high, 0 medium, 1 low");
    const { scanStatus, scanResults, scanFinishedAt } = await deployment();
    expect(scanStatus).toBe("passed");
    expect(scanFinishedAt).toBeInstanceOf(Date);
    expect(scanResults).toMatchObject({
      summary: { critical: 1, high: 0, medium: 0, low: 1, unknown: 1, total: 3 },
      scannedAt: expect.any(Number),
    });
    expect(scanResults!.top.map(({ id }) => id)).toEqual(["C", "L", "?"]);
    expect(scanResults!.top[0]).toMatchObject({ pkg: "p", severity: "CRITICAL", fixed: "2" });
  });

  it("that fails is told, and stops nothing", async () => {
    await configure({ scanEnabled: true });
    for (const scan of [new Error("no database"), "not json"]) {
      h.scan = scan;
      expect(await run()).toBe("ok");
      expect(await deployment()).toMatchObject({ status: "success", scanStatus: "error" });
    }
    expect(h.logged).toContain("Vulnerability scan failed: no database");
  });
});

describe("the health check", () => {
  const quick = { healthCheckInterval: 0, healthCheckRetries: 2, healthCheckTimeout: 1 };

  it("asks its first domain, or its port, until it answers", async () => {
    await configure({ ...quick, healthCheckType: "http", healthCheckPath: "up" });
    const statuses = [503, 302];
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (url: string, options: any) => {
      expect(options.redirect).toBe("manual");
      fetched.push(url);
      return { status: statuses.shift() ?? 200 };
    });
    await run();
    expect(fetched).toEqual(["http://localhost:3000/up", "http://localhost:3000/up"]);
    expect(h.logged).toContain("HTTP 503 (expected 2xx/3xx)");
    expect(h.logged).toContain("✓ Health check passed (2 attempt(s)");
    await addDomain();
    await run();
    expect(fetched.at(-1)).toBe("https://web.io/up");
  });

  it("only stops the deployment if it is required", async () => {
    await configure({ ...quick, healthCheckType: "http" });
    vi.stubGlobal("fetch", async () => {
      throw new Error("refused");
    });
    expect(await run()).toBe("ok");
    expect(h.logged).toContain("container is running but may not be ready");
    await configure({ healthCheckRequired: true });
    expect(await run()).toBe("Health check failed after 2 attempt(s): refused");
    expect((await deployment()).status).toBe("failed");
  });

  it("is passed over with nothing to ask", async () => {
    for (const healthCheckType of ["http", "tcp"]) {
      await configure({ ...quick, healthCheckType, port: null, healthCheckRequired: true });
      expect(await run()).toBe("ok");
    }
    expect(h.logged).toContain("No domain or port configured for HTTP health check");
    expect(h.logged).toContain("No port configured for TCP health check");
  });

  it("may be a connection", async () => {
    const server = createServer((socket) => socket.destroy());
    await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
    const { port } = server.address() as AddressInfo;
    await configure({ ...quick, healthCheckType: "tcp", port, healthCheckRequired: true });
    expect(await run()).toBe("ok");
    expect(h.logged).toContain("✓ TCP connection established");
    await new Promise((resolve) => server.close(resolve));
    expect(await run()).toMatch(/Health check failed after 2/);
  });
});

describe("one that does not work once started", () => {
  const ill = async () => {
    vi.stubGlobal("fetch", async () => ({ status: 500 }));
    await configure({ healthCheckType: "http", healthCheckRequired: true });
    await configure({ healthCheckInterval: 0, healthCheckRetries: 1 });
  };
  const old = "deploykit/web:old";

  it("is replaced by what ran before", async () => {
    await configure({ containerImage: old, containerId: "old" });
    await ill();
    expect(await run()).toMatch(/Health check failed/);
    expect(all("createAndStart").map(([{ image }]: any) => image)).toEqual([
      `deploykit/web:${head.slice(0, 12)}`,
      old,
    ]);
    expect(all("remove")).toHaveLength(2);
    expect(await application()).toMatchObject({ status: "running", containerImage: old });
    expect(await deployment()).toMatchObject({ status: "failed", imageName: null });
    expect(h.logged).toContain("The previous version is running again");
  });

  it("also if it does not even start", async () => {
    await configure({ containerImage: old });
    h.fail = { createAndStart: new Error("port is taken") };
    // Neither does the previous one, here.
    expect(await run()).toBe("port is taken");
    expect(all("createAndStart")).toHaveLength(2);
    expect((await application()).status).toBe("error");
    expect(h.logged).toContain("Could not go back to the previous version: port is taken");
  });

  it("stays if there is nothing else to run", async () => {
    await ill();
    for (const image of [null, `deploykit/web:${head.slice(0, 12)}`, "deploykit/web:gone"]) {
      h.calls = [];
      h.gone = image === "deploykit/web:gone";
      await configure({ containerImage: image });
      expect(await run()).toMatch(/Health check failed/);
      expect(all("createAndStart")).toHaveLength(1);
      expect((await application()).status).toBe("error");
    }
    expect(h.logged).toContain("is gone: it cannot be restored");
  });
});

describe("the credentials", () => {
  const connect = async () => {
    const { githubInstallations } = await import("../../../src/db/schema/index");
    await db.delete(githubApps);
    const [app] = await db
      .insert(githubApps)
      .values({
        appId: 1,
        slug: "dk",
        name: "dk",
        ownerLogin: "me",
        ownerType: "User",
        htmlUrl: "x",
        clientId: "x",
        clientSecret: "x",
        privateKey: "x",
        webhookSecret: "x",
      } as any)
      .returning();
    const [installation] = await db
      .insert(githubInstallations)
      .values({
        githubAppId: app!.id,
        installationId: 1,
        accountLogin: "me",
        accountType: "User",
      } as any)
      .returning();
    await configure({ githubInstallationId: installation!.id });
  };
  beforeEach(async () => {
    h.remote = true;
  });
  const token = () => call("remote clone")[0].token;

  it("are the App's, then its own token, then none", async () => {
    await run();
    expect(token()).toBeUndefined();
    const { encrypt } = await import("../../../src/shared/infrastructure/security/encryption");
    await configure({ sourceToken: encrypt("pat") });
    h.calls = [];
    await run();
    expect(token()).toBe("pat");
    await connect();
    h.calls = [];
    await run();
    expect(token()).toBe("ghs_app");
    expect(h.logged).toContain("Using GitHub App installation credentials");
    h.fail = { token: new Error("suspended") };
    h.calls = [];
    expect(await run()).toBe("ok");
    expect(token()).toBe("pat");
    await configure({ sourceToken: null });
    expect(await run()).toMatch(/Could not get GitHub App credentials for "web": suspended/);
  });
});

it("a token never reaches the image, which .git may", async () => {
  const { encrypt } = await import("../../../src/shared/infrastructure/security/encryption");
  const url = "https://git.example.com/web";
  await configure({ repositoryUrl: url, sourceToken: encrypt("s3cret-pat") });
  // Git goes to the test's repository instead, if it is given the token.
  vi.stubEnv("GIT_CONFIG_COUNT", "1");
  vi.stubEnv("GIT_CONFIG_KEY_0", `url.${repository.replaceAll("\\", "/")}.insteadOf`);
  vi.stubEnv("GIT_CONFIG_VALUE_0", "https://x-access-token:s3cret-pat@git.example.com/web");
  let config = "";
  h.onBuild = (context) => (config = readFileSync(join(context, ".git/config"), "utf8"));
  expect(await run()).toBe("ok");
  vi.unstubAllEnvs();
  expect(config).toContain(url);
  expect(config).not.toContain("s3cret-pat");
  expect(h.logged).not.toContain("s3cret-pat");
});

describe("on a remote server", () => {
  beforeEach(() => void (h.remote = true));

  it("is cloned and built there", async () => {
    await configure({ envVars: await environment({ A: "1" }), rootDirectory: "node" });
    await configure({ buildArgs: { ARG: "v" }, dockerfilePath: "D", scanEnabled: true });
    expect(await run()).toBe("ok");
    const path = `/tmp/deploykit-builds/${deploymentId}`;
    const image = `deploykit/web:${"b".repeat(12)}`;
    expect(call("remote clone")).toEqual([
      { url: repository, branch: "main", destPath: path, token: undefined },
    ]);
    expect(call("remote env")).toEqual([`${path}/node`, { A: "1" }]);
    expect(call("remote build")).toEqual([`${path}/node`, image, "D", { ARG: "v" }]);
    expect(call("remote cleanup")).toEqual([path]);
    expect(call("createAndStart")[0]).toMatchObject({ image, skipPull: true });
    expect(await deployment()).toMatchObject({
      status: "success",
      commitHash: "b".repeat(40),
      commitMessage: "far",
      scanStatus: "skipped",
    });
    expect(h.logged).toContain("Deploying to remote server");
    expect(h.scanned).toEqual([]);
  });
});

it("what was cloned on a remote server is deleted even if it cannot be built", async () => {
  h.remote = true;
  await configure({ envVars: await environment({ A: "1" }) });
  h.fail = { "remote build": new Error("no space") };
  expect(await run()).toBe("no space");
  expect(call("remote cleanup")).toEqual([`/tmp/deploykit-builds/${deploymentId}`]);
});

describe("a deployment that fails", () => {
  it("says why, everywhere, and leaves nothing behind", async () => {
    const queued = "a".repeat(40);
    await queue({ commitHash: queued });
    h.fail = { build: new Error("no space") };
    expect(await run()).toBe("no space");
    expect(await deployment()).toMatchObject({
      status: "failed",
      errorMessage: "no space",
      finishedAt: expect.any(Date),
      commitHash: head,
      imageName: null,
    });
    expect((await application()).status).toBe("error");
    expect(h.logged).toContain("✗ Deployment failed: no space\n");
    expect(all("remove")).toEqual([]);
    expect(all("status").at(-1)).toEqual([
      deploymentId,
      "failed",
      { applicationId: appId, error: "no space" },
    ]);
    expect(call("outcome")).toEqual([
      deploymentId,
      appId,
      "failure",
      { description: "Deploy failed: no space", sha: head },
    ]);
    expect(all("github").at(-1)).toEqual([
      deploymentId,
      "failure",
      { description: "Deploy failed", sha: queued },
    ]);
    expect(all("notify")).toEqual([
      [
        {
          event: "deploy.failed",
          projectId,
          title: "Deploy failed: web",
          message: "Deployment of web failed: no space",
          meta: {
            applicationId: appId,
            applicationName: "web",
            deploymentId,
            branch: "main",
            error: "no space",
          },
        },
      ],
    ]);
    expect(existsSync(checkout())).toBe(false);
    expect(order().at(-1)).toBe("unlock");
  });

  it("because the repository is not there also ends", async () => {
    await configure({ repositoryUrl: join(repository, "gone") });
    expect(await run()).toMatch(/git clone failed with exit code/);
    expect((await deployment()).status).toBe("failed");
  });

  it("because the application was deleted meanwhile starts nothing", async () => {
    h.onBuild = () => db.delete(applications);
    expect(await run()).toBe("Application was deleted while the deployment was running");
    expect(order()).not.toContain("remove");
    expect(order()).not.toContain("notify");
    expect(order().at(-1)).toBe("unlock");
    expect(existsSync(checkout())).toBe(false);
    expect(await run()).toBe("Application not found");
  });
});
